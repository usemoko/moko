import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { AuthCredential, StoredAuthCredential } from '@moko/agent-auth'
import { afterEach } from 'vite-plus/test'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function tempDbPath(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'moko-store-test-'))
  dirs.push(dir)
  return join(dir, 'agent-auth.db')
}

function oauth(overrides: Partial<Extract<AuthCredential, { type: 'oauth' }>> = {}) {
  return {
    type: 'oauth' as const,
    refresh: 'refresh-1',
    access: 'access-1',
    expires: Date.now() + 3_600_000,
    ...overrides,
  }
}

function identityOf(row: StoredAuthCredential): string {
  const { credential } = row
  if (credential.type !== 'oauth') {
    throw new Error('expected an oauth row')
  }
  return `${credential.email ?? 'no-email'}|${credential.orgId ?? 'no-org'}`
}

export { identityOf, oauth, tempDbPath }
