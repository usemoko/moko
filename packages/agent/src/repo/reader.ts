import { open, readdir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { extname, isAbsolute, parse, relative, resolve, sep } from 'node:path'

const IGNORED_DIRS: ReadonlySet<string> = new Set([
  '.git',
  '.hg',
  '.svn',
  'node_modules',
  '.venv',
  'venv',
  '__pycache__',
  '.next',
  '.turbo',
  '.cache',
  'target',
])

const BINARY_EXTENSIONS: ReadonlySet<string> = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.bmp',
  '.pdf',
  '.zip',
  '.gz',
  '.tgz',
  '.tar',
  '.7z',
  '.rar',
  '.jar',
  '.class',
  '.so',
  '.dylib',
  '.dll',
  '.exe',
  '.o',
  '.a',
  '.wasm',
  '.pyc',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.mp3',
  '.mp4',
  '.mov',
  '.wav',
  '.sqlite',
  '.db',
])

const SECRET_FILE = /^\.env(?:\..+)?$/u

const SECRET_NAMES: ReadonlySet<string> = new Set([
  '.ssh',
  '.aws',
  '.gnupg',
  '.kube',
  '.docker',
  '.netrc',
  '.npmrc',
  '.pypirc',
  '.git-credentials',
])

const SECRET_KEY_FILE = /^id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?$|\.(?:pem|key|p12|pfx)$/iu

interface RepoLimits {
  maxReadBytes: number
  maxSearchFileBytes: number
  maxListEntries: number
  maxWalkFiles: number
  maxSearchHits: number
  maxLineLength: number
}

const DEFAULT_REPO_LIMITS: RepoLimits = {
  maxReadBytes: 64_000,
  maxSearchFileBytes: 512_000,
  maxListEntries: 400,
  maxWalkFiles: 5000,
  maxSearchHits: 40,
  maxLineLength: 200,
}

class RepoAccessError extends Error {}

interface RepoListing {
  files: string[]
  truncated: boolean
}

interface RepoFile {
  path: string
  text: string
  truncated: boolean
}

interface RepoSearchHit {
  path: string
  line: number
  text: string
}

interface RepoSearch {
  hits: RepoSearchHit[]
  truncated: boolean
}

interface RepoReader {
  readonly root: string
  list: (dir?: string) => Promise<RepoListing>
  read: (path: string) => Promise<RepoFile>
  search: (query: string, dir?: string) => Promise<RepoSearch>
}

function isIgnoredName(name: string): boolean {
  return (
    IGNORED_DIRS.has(name) ||
    SECRET_NAMES.has(name) ||
    SECRET_FILE.test(name) ||
    SECRET_KEY_FILE.test(name)
  )
}

function isBinaryName(name: string): boolean {
  return BINARY_EXTENSIONS.has(extname(name).toLowerCase())
}

function toPosix(path: string): string {
  return path.split(sep).join('/')
}

function within(root: string, target: string): boolean {
  return target === root || target.startsWith(root + sep)
}

async function resolveRoot(rootPath: string): Promise<string> {
  if (!isAbsolute(rootPath)) {
    throw new RepoAccessError('The project folder must be an absolute path.')
  }
  let root: string
  try {
    root = await realpath(rootPath)
  } catch {
    throw new RepoAccessError('The project folder does not exist.')
  }
  const info = await stat(root)
  if (!info.isDirectory()) {
    throw new RepoAccessError('The project folder is not a directory.')
  }
  if (root === parse(root).root || root === (await realpath(homedir()).catch(() => homedir()))) {
    throw new RepoAccessError('Choose a project folder, not the whole drive or home folder.')
  }
  return root
}

async function resolveInside(root: string, path: string): Promise<string> {
  const requested = path.trim() === '' ? '.' : path.trim()
  if (isAbsolute(requested)) {
    throw new RepoAccessError('Use a path relative to the project folder.')
  }
  const lexical = resolve(root, requested)
  if (!within(root, lexical)) {
    throw new RepoAccessError('That path is outside the project folder.')
  }
  const segments = toPosix(relative(root, lexical)).split('/')
  if (segments.some((segment) => segment !== '' && isIgnoredName(segment))) {
    throw new RepoAccessError('That path is not available.')
  }
  let real: string
  try {
    real = await realpath(lexical)
  } catch {
    throw new RepoAccessError('That path does not exist.')
  }
  if (!within(root, real)) {
    throw new RepoAccessError('That path is outside the project folder.')
  }
  return real
}

async function readHead(path: string, bytes: number): Promise<Buffer> {
  const handle = await open(path, 'r')
  try {
    const buffer = Buffer.alloc(bytes)
    const { bytesRead } = await handle.read(buffer, 0, bytes, 0)
    return buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}

function looksBinary(buffer: Buffer): boolean {
  return buffer.subarray(0, 8000).includes(0)
}

async function* walk(
  dir: string,
  budget: { files: number },
): AsyncGenerator<string, void, undefined> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  entries.sort((left, right) => left.name.localeCompare(right.name))
  for (const entry of entries) {
    if (budget.files <= 0) return
    if (isIgnoredName(entry.name)) continue
    const full = resolve(dir, entry.name)
    if (entry.isDirectory()) {
      yield* walk(full, budget)
    } else if (entry.isFile() && !isBinaryName(entry.name)) {
      budget.files -= 1
      yield full
    }
  }
}

function createRepoReader(
  rootPath: string,
  limits: RepoLimits = DEFAULT_REPO_LIMITS,
): Promise<RepoReader> {
  return resolveRoot(rootPath).then((root) => {
    const display = (full: string) => toPosix(relative(root, full))

    const list = async (dir = '.'): Promise<RepoListing> => {
      const start = await resolveInside(root, dir)
      const files: string[] = []
      for await (const file of walk(start, { files: limits.maxWalkFiles })) {
        if (files.length >= limits.maxListEntries) return { files, truncated: true }
        files.push(display(file))
      }
      return { files, truncated: false }
    }

    const read = async (path: string): Promise<RepoFile> => {
      const target = await resolveInside(root, path)
      const info = await stat(target)
      if (!info.isFile()) {
        throw new RepoAccessError('That path is not a file.')
      }
      if (isBinaryName(target)) {
        throw new RepoAccessError('That file is binary.')
      }
      const head = await readHead(target, Math.min(info.size, limits.maxReadBytes))
      if (looksBinary(head)) {
        throw new RepoAccessError('That file is binary.')
      }
      return {
        path: display(target),
        text: head.toString('utf8'),
        truncated: info.size > limits.maxReadBytes,
      }
    }

    const search = async (query: string, dir = '.'): Promise<RepoSearch> => {
      const needle = query.trim().toLowerCase()
      if (needle.length === 0) {
        throw new RepoAccessError('Search text is required.')
      }
      const start = await resolveInside(root, dir)
      const hits: RepoSearchHit[] = []
      for await (const file of walk(start, { files: limits.maxWalkFiles })) {
        const info = await stat(file)
        if (info.size > limits.maxSearchFileBytes) continue
        const buffer = await readHead(file, info.size)
        if (looksBinary(buffer)) continue
        const lines = buffer.toString('utf8').split('\n')
        for (const [index, line] of lines.entries()) {
          if (!line.toLowerCase().includes(needle)) continue
          if (hits.length >= limits.maxSearchHits) return { hits, truncated: true }
          hits.push({
            path: display(file),
            line: index + 1,
            text: line.trim().slice(0, limits.maxLineLength),
          })
        }
      }
      return { hits, truncated: false }
    }

    return { root, list, read, search }
  })
}

export { createRepoReader, DEFAULT_REPO_LIMITS, RepoAccessError, resolveRoot }
export type { RepoFile, RepoLimits, RepoListing, RepoReader, RepoSearch, RepoSearchHit }
