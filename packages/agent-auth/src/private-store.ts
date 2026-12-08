import { execFileSync } from 'node:child_process'
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, statSync } from 'node:fs'
import { userInfo } from 'node:os'
import { dirname } from 'node:path'

const SIDE_SUFFIXES = ['-wal', '-shm', '-journal']

interface PrivateStoreHost {
  platform: NodeJS.Platform
  icacls: (args: string[]) => void
}

const defaultHost: PrivateStoreHost = {
  platform: process.platform,
  icacls: (args) => {
    execFileSync('icacls', args, { stdio: 'ignore', windowsHide: true })
  },
}

class PrivateStoreError extends Error {
  constructor(path: string, cause: unknown) {
    super(`cannot restrict ${path} to the current user`, { cause })
    this.name = 'PrivateStoreError'
  }
}

function touch(path: string): void {
  closeSync(openSync(path, 'a', 0o600))
}

function protectPosix(path: string): void {
  chmodSync(path, 0o600)
  const stat = statSync(path)
  if ((stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.()) {
    throw new Error(`mode ${(stat.mode & 0o777).toString(8)} uid ${stat.uid}`)
  }
}

function windowsAccount(): string {
  const domain = process.env.USERDOMAIN
  const { username } = userInfo()
  return domain ? `${domain}\\${username}` : username
}

function protectWindows(path: string, host: PrivateStoreHost): void {
  host.icacls([path, '/inheritance:r', '/grant:r', `${windowsAccount()}:F`])
}

function protect(path: string, host: PrivateStoreHost, create: boolean): void {
  try {
    if (create) {
      touch(path)
    } else if (!existsSync(path)) {
      return
    }
    if (host.platform === 'win32') {
      protectWindows(path, host)
    } else {
      protectPosix(path)
    }
  } catch (error) {
    throw new PrivateStoreError(path, error)
  }
}

function preparePrivateStorePath(dbPath: string, host: PrivateStoreHost = defaultHost): void {
  if (dbPath === ':memory:') {
    return
  }
  mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 })
  protect(dbPath, host, true)
  for (const suffix of SIDE_SUFFIXES) {
    protect(dbPath + suffix, host, host.platform === 'win32' && suffix !== '-journal')
  }
}

export { preparePrivateStorePath, PrivateStoreError }
export type { PrivateStoreHost }
