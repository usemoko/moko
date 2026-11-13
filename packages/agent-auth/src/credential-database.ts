/**
 * Credential store database setup (spec #21): creating/opening the SQLite
 * file with owner-only permissions and running the migration ladder. The
 * driver is Node's built-in `node:sqlite` (see ADR 0002): `DatabaseSync`
 * for `Database`, `exec` for multi-statement DDL, and explicit BEGIN/COMMIT
 * transactions in place of Bun's `db.transaction` helper.
 */

import { chmodSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { migrateSchema } from './credential-migrations.js'

/**
 * Opens (creating if needed) the credential store database file and runs
 * the migration ladder to the supported schema version.
 *
 * @param {string} dbPath - the database file path.
 * @returns {DatabaseSync} the open, migrated database handle.
 */
function prepareCredentialDatabase(dbPath: string): DatabaseSync {
  mkdirSync(dirname(dbPath), { recursive: true })
  const db = new DatabaseSync(dbPath)
  try {
    chmodSync(dbPath, 0o600)
  } catch {
    // Best-effort owner-only permissions (e.g. ignored on Windows).
  }
  // busy_timeout must be installed BEFORE the first lock-taking statement
  // (the WAL pragma below); upstream issue can1357/oh-my-pi#2421.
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
