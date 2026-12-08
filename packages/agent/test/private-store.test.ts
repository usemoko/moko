import { access, chmod, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createCredentialStore } from '@moko/agent-auth'
import { preparePrivateStorePath, PrivateStoreError } from '@moko/agent-auth/private-store'
import { createLearningStore } from '@moko/learning'
import { afterEach, describe, expect, it } from 'vite-plus/test'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'moko-private-store-'))
  dirs.push(dir)
  return dir
}

async function mode(path: string): Promise<number> {
  const stats = await stat(path)
  return stats.mode & 0o777
}

function deniedIcacls(): void {
  throw new Error('access denied')
}

describe.skipIf(process.platform === 'win32')('private SQLite stores on POSIX (#112)', () => {
  it('creates the credential store, its WAL side files and a new parent directory owner-only', async () => {
    const dir = join(await tempDir(), 'nested')
    const dbPath = join(dir, 'agent-auth.db')
    createCredentialStore(dbPath)
    expect(await mode(dir)).toBe(0o700)
    expect(await mode(dbPath)).toBe(0o600)
    expect(await mode(`${dbPath}-wal`)).toBe(0o600)
    expect(await mode(`${dbPath}-shm`)).toBe(0o600)
  })

  it('tightens an existing learning store and its side files before opening it', async () => {
    const dbPath = join(await tempDir(), 'learning.db')
    await writeFile(dbPath, '')
    await writeFile(`${dbPath}-wal`, '')
    await chmod(dbPath, 0o644)
    await chmod(`${dbPath}-wal`, 0o644)
    createLearningStore(dbPath)
    expect(await mode(dbPath)).toBe(0o600)
    expect(await mode(`${dbPath}-wal`)).toBe(0o600)
    expect(await mode(`${dbPath}-shm`)).toBe(0o600)
  })

  it('refuses an override path that cannot be made private', () => {
    expect(() => preparePrivateStorePath('/proc/version')).toThrow(PrivateStoreError)
  })
})

describe('private SQLite stores on Windows (#112)', () => {
  it('restricts the database and pre-created WAL side files to the current user', async () => {
    const dbPath = join(await tempDir(), 'learning.db')
    const calls: string[][] = []
    preparePrivateStorePath(dbPath, { platform: 'win32', icacls: (args) => calls.push(args) })
    expect(calls.map((args) => args[0])).toEqual([dbPath, `${dbPath}-wal`, `${dbPath}-shm`])
    expect(calls.map((args) => args.slice(1, 3))).toEqual(
      Array.from({ length: 3 }, () => ['/inheritance:r', '/grant:r']),
    )
    await expect(access(`${dbPath}-journal`)).rejects.toThrow()
  })

  it('fails instead of opening when the ACL cannot be applied', async () => {
    const dbPath = join(await tempDir(), 'agent-auth.db')
    expect(() =>
      preparePrivateStorePath(dbPath, { platform: 'win32', icacls: deniedIcacls }),
    ).toThrow(PrivateStoreError)
  })
})

it('keeps in-memory stores free of filesystem checks', () => {
  expect(() => createCredentialStore(':memory:')).not.toThrow()
  expect(() => createLearningStore(':memory:')).not.toThrow()
})
