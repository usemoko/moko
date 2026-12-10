import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'

import { createRepoReader, DEFAULT_REPO_LIMITS, RepoAccessError } from '../src/repo/reader'
import type { RepoReader } from '../src/repo/reader'
import { repoTools } from '../src/routes/chat/repo-tools'

let base = ''
let root = ''
let reader: RepoReader

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'moko-repo-'))
  root = join(base, 'project')
  await mkdir(join(root, 'src'), { recursive: true })
  await mkdir(join(root, '.git'), { recursive: true })
  await mkdir(join(root, 'node_modules', 'dep'), { recursive: true })
  await writeFile(join(root, 'src', 'app.js'), 'export function greet() {\n  return "hi"\n}\n')
  await writeFile(join(root, 'README.md'), '# Todo app\n')
  await writeFile(join(root, '.git', 'config'), '[core]\n')
  await writeFile(join(root, 'node_modules', 'dep', 'index.js'), 'greet()\n')
  await writeFile(join(root, '.env'), 'API_KEY=secret\n')
  await writeFile(join(root, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  await writeFile(join(root, 'blob.dat'), Buffer.from([0x61, 0x00, 0x62]))
  await writeFile(join(base, 'outside.txt'), 'OUTSIDE_SECRET\n')
  reader = await createRepoReader(root)
})

afterEach(async () => {
  await rm(base, { recursive: true, force: true })
})

async function rejects(promise: Promise<unknown>, message: RegExp): Promise<void> {
  await expect(promise).rejects.toBeInstanceOf(RepoAccessError)
  await expect(promise).rejects.toThrow(message)
}

describe('Repo reader (#162)', () => {
  it('lists text files and skips .git, node_modules, secrets and binaries', async () => {
    const listing = await reader.list()
    expect(listing).toEqual({ files: ['blob.dat', 'README.md', 'src/app.js'], truncated: false })
  })

  it('reads a file by its relative path', async () => {
    const file = await reader.read('src/app.js')
    expect(file).toMatchObject({ path: 'src/app.js', truncated: false })
    expect(file.text).toContain('greet')
  })

  it('refuses paths that escape the project folder', async () => {
    await rejects(reader.read('../outside.txt'), /outside the project folder/u)
    await rejects(reader.read('src/../../outside.txt'), /outside the project folder/u)
    await rejects(reader.read(join(base, 'outside.txt')), /relative to the project folder/u)
    await rejects(reader.list('..'), /outside the project folder/u)
    await rejects(reader.search('secret', '../'), /outside the project folder/u)
  })

  it('refuses symlinks that point outside the project folder', async () => {
    await symlink(join(base, 'outside.txt'), join(root, 'link.txt'))
    await symlink(base, join(root, 'parent'))
    await rejects(reader.read('link.txt'), /outside the project folder/u)
    await rejects(reader.read('parent/outside.txt'), /outside the project folder/u)
    expect((await reader.list()).files).not.toContain('link.txt')
    expect((await reader.search('OUTSIDE_SECRET')).hits).toEqual([])
  })

  it('refuses ignored folders, secrets and binary files', async () => {
    await rejects(reader.read('.git/config'), /not available/u)
    await rejects(reader.read('node_modules/dep/index.js'), /not available/u)
    await rejects(reader.read('.env'), /not available/u)
    await rejects(reader.read('logo.png'), /binary/u)
    await rejects(reader.read('blob.dat'), /binary/u)
    await rejects(reader.read('src'), /not a file/u)
    await rejects(reader.read('missing.js'), /does not exist/u)
  })

  it('searches text files case-insensitively without entering ignored folders', async () => {
    const result = await reader.search('GREET')
    expect(result).toEqual({
      hits: [{ path: 'src/app.js', line: 1, text: 'export function greet() {' }],
      truncated: false,
    })
  })

  it('caps read size, listing size and search hits', async () => {
    await writeFile(join(root, 'big.txt'), 'x'.repeat(200))
    for (let i = 0; i < 5; i += 1) await writeFile(join(root, `f${i}.txt`), 'needle\n')
    const tight = await createRepoReader(root, {
      ...DEFAULT_REPO_LIMITS,
      maxReadBytes: 50,
      maxListEntries: 3,
      maxSearchHits: 2,
    })
    expect(await tight.read('big.txt')).toMatchObject({ text: 'x'.repeat(50), truncated: true })
    expect(await tight.list()).toMatchObject({ truncated: true })
    expect((await tight.list()).files).toHaveLength(3)
    expect(await tight.search('needle')).toMatchObject({ truncated: true })
  })

  it('rejects a relative or missing project folder', async () => {
    await rejects(createRepoReader('project'), /absolute path/u)
    await rejects(createRepoReader(join(base, 'nope')), /does not exist/u)
    await rejects(createRepoReader(join(base, 'outside.txt')), /not a directory/u)
  })
})

describe('Repo tools (#162)', () => {
  it('refuses the filesystem root and the home folder as a project folder', async () => {
    await rejects(createRepoReader('/'), /not the whole drive or home folder/u)
    await rejects(createRepoReader(homedir()), /not the whole drive or home folder/u)
  })

  it('hides credential files and folders', async () => {
    await mkdir(join(root, '.ssh'))
    await writeFile(join(root, '.ssh', 'config'), 'Host x\n')
    await writeFile(join(root, 'id_ed25519'), 'KEY\n')
    await writeFile(join(root, 'server.pem'), 'KEY\n')
    await writeFile(join(root, '.npmrc'), '//registry/:_authToken=x\n')
    expect((await reader.list()).files).toEqual(['blob.dat', 'README.md', 'src/app.js'])
    await rejects(reader.read('.ssh/config'), /not available/u)
    await rejects(reader.read('id_ed25519'), /not available/u)
    await rejects(reader.read('server.pem'), /not available/u)
  })

  it('exposes only read-only tools', () => {
    expect(repoTools(reader).map((tool) => tool.name)).toEqual([
      'list_repo_files',
      'read_repo_file',
      'search_repo',
    ])
  })

  it('returns errors as tool results without ending the turn', async () => {
    const read = repoTools(reader).find((tool) => tool.name === 'read_repo_file')!
    const escaped = await read.execute('call', { path: '../outside.txt' })
    expect(escaped).toMatchObject({ isError: true })
    expect(escaped.terminate).toBeUndefined()
    expect(JSON.stringify(escaped)).not.toContain('OUTSIDE_SECRET')
    const ok = await read.execute('call', { path: 'src/app.js' })
    expect(ok.isError).toBeUndefined()
    expect(JSON.stringify(ok.content)).toContain('greet')
    expect(await read.execute('call', {})).toMatchObject({ isError: true })
  })
})
