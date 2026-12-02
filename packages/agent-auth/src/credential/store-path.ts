/**
 * Credential store database path resolution (spec #21).
 *
 * The database is a plaintext file at a platform app-data path, overridable
 * through the `MOKO_CREDENTIAL_STORE_PATH` environment variable so tests and
 * local mode never touch a real user database.
 */

import { homedir } from 'node:os'
import { join } from 'node:path'

const CREDENTIAL_STORE_PATH_ENV = 'MOKO_CREDENTIAL_STORE_PATH'

function credentialStorePath(): string {
  const override = process.env[CREDENTIAL_STORE_PATH_ENV]
  if (override !== undefined && override.trim().length > 0) {
    return override
  }
  return defaultCredentialStorePath()
}

function defaultCredentialStorePath(): string {
  switch (process.platform) {
    case 'darwin': {
      return join(homedir(), 'Library', 'Application Support', 'moko', 'agent-auth.db')
    }
    case 'win32': {
      return join(
        process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'),
        'moko',
        'agent-auth.db',
      )
    }
    default: {
      return join(
        process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share'),
        'moko',
        'agent-auth.db',
      )
    }
  }
}

export { credentialStorePath }
