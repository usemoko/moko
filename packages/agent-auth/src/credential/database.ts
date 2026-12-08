/**
 * Credential store database setup (spec #21): creating/opening the SQLite
 * file with owner-only permissions and running the migration ladder.
 *
 * Skimmed from oh-my-pi's database-open prelude in
 * `packages/ai/src/auth/sqlite-credential-store.ts` (MIT): the WAL/
 * synchronous pragmas and the `busy_timeout`-before-first-lock ordering
 * (upstream issue can1357/oh-my-pi#2421), plus the owner-only (0600)
 * permission best-effort chmod. The driver is Node's built-in `node:sqlite`
 * (see ADR 0002): `DatabaseSync` for `Database`, `exec` for multi-statement
 * DDL, and explicit BEGIN/COMMIT transactions in place of Bun's
 * `db.transaction` helper; the schema-version table DDL and the migration
 * ladder itself (moko version 1) are moko-original.
 */

import { DatabaseSync } from 'node:sqlite'

import { preparePrivateStorePath } from '../private-store.js'
import { migrateSchema } from './migrations.js'

function prepareCredentialDatabase(dbPath: string): DatabaseSync {
  preparePrivateStorePath(dbPath)
  const db = new DatabaseSync(dbPath)
  db.exec('PRAGMA busy_timeout = 5000')
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS auth_schema_version (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      version INTEGER NOT NULL
    );
  `)
  migrateSchema(db)
  return db
}

export { prepareCredentialDatabase }
