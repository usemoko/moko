import type { Auth, AuthConfig } from '@moko/auth'
import { createAuth } from '@moko/auth'
import type { Database } from '@moko/db'
import { createDb } from '@moko/db'

/**
 * Injected server configuration. All configuration arrives as an explicit
 * factory parameter — no module outside the entry points may read a runtime
 * env global. Extends {@link AuthConfig} so the auth-facing fields stay
 * synchronized with what `createAuth` requires.
 *
 * - Workers production: {@link ServerEnv.DB} carries the D1 binding.
 * - Local Node: {@link ServerEnv.MOKO_LOCAL_DB_URL} points at a SQLite file.
 */
interface ServerEnv extends AuthConfig {
  /** Cloudflare D1 binding (Workers entry point only) */
  DB?: D1Database
  /** Local SQLite file URL, e.g. `file:./local.db` (local Node entry only) */
  MOKO_LOCAL_DB_URL?: string
}

interface ServerServices {
  env: ServerEnv
  db: Database
  auth: Auth
}

const DEFAULT_LOCAL_DB_URL = 'file:./local.db'

/**
 * Service factory: builds the per-process singletons (db, auth) from injected
 * env. Called by the composition root (`createServer` in `server.ts`) so every
 * entry point shares one construction path.
 *
 * @param {ServerEnv} env - the injected server configuration
 * @returns {ServerServices} the shared per-process services
 */
function createServices(env: ServerEnv): ServerServices {
  const db = env.DB
    ? createDb({ d1: env.DB })
    : createDb({ sqlite: (env.MOKO_LOCAL_DB_URL ?? DEFAULT_LOCAL_DB_URL).replace(/^file:/u, '') })
  const auth = createAuth(env, db)
  return { env, db, auth }
}

export { createServices, type ServerEnv, type ServerServices }
