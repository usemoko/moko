/// <reference types="@cloudflare/workers-types" />
import { drizzle as drizzleD1 } from 'drizzle-orm/d1'
import { drizzle as drizzleLibsql } from 'drizzle-orm/libsql'
import { migrate as migrateLibsql } from 'drizzle-orm/libsql/migrator'
import type { MigrationConfig } from 'drizzle-orm/migrator'

import type { Database } from './database'
// oxlint-disable unicorn/prefer-export-from -- Database is both used locally and re-exported
import { relations } from './relations'

export type { Database } from './database'

type DbDriver = { d1: D1Database } | { sqlite: string }

/**
 * Creates the drizzle-typed database client over the driver seam: a D1
 * binding in production, a local SQLite file in development.
 *
 * @param {DbDriver} driver - D1 binding or local SQLite file path
 * @returns {Database} the drizzle client (sqlite dialect throughout)
 */
function createDb(driver: DbDriver): Database {
  if ('sqlite' in driver) {
    return drizzleLibsql(`file:${driver.sqlite}`, { relations })
  }
  return drizzleD1(driver.d1, { relations }) as unknown as Database
}

/**
 * Applies pending migrations to a local SQLite database. Local mode only —
 * production D1 migrations run at deploy time via drizzle-kit's D1 HTTP
 * driver.
 *
 * @param {Database} db - the local SQLite drizzle client
 * @param {MigrationConfig} config - migration config, e.g. `{ migrationsFolder }`
 * @returns {Promise<object | undefined>} the migrator result
 */
function migrateLocalDb(db: Database, config: MigrationConfig) {
  return migrateLibsql(db, config)
}

export { createDb, migrateLocalDb, type DbDriver }
