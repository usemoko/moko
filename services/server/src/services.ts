import type { Auth } from '@moko/auth'
import { createAuth } from '@moko/auth'
import type { Database } from '@moko/db'
import { createDb } from '@moko/db'

/**
 * Injected server configuration. All configuration arrives as an explicit
 * factory parameter — no module outside the entry points may read a runtime
 * env global.
 *
 * - Workers production: {@link ServerEnv.DB} carries the D1 binding.
 * - Local Node: {@link ServerEnv.MOKO_LOCAL_DB_URL} points at a SQLite file.
 */
interface ServerEnv {
  BETTER_AUTH_SECRET: string
  BETTER_AUTH_URL: string
  CORS_ORIGIN: string
  GITHUB_CLIENT_ID: string
  GITHUB_CLIENT_SECRET: string
  MOKO_DEEP_LINK_SCHEME: string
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
 * Composition root: builds the per-process singletons (db, auth) exactly once
 * from injected env. Both entry points (Workers, local Node) construct the
 * services through this factory.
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
