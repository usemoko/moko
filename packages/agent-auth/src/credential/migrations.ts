/**
 * Schema migration ladder for the credential store database (spec #21).
 *
 * Skimmed from oh-my-pi `packages/ai/src/auth/sqlite-credential-store.ts`
 * (MIT), trimmed to this package's own lineage: version 1 is the initial
 * schema (upstream's 0→8 ladder is intentionally not inherited — this
 * package starts its own lineage, per spec #21).
 */

import type { DatabaseSync } from 'node:sqlite'

const AUTH_SCHEMA_VERSION = 1
const SQLITE_NOW_EPOCH = "CAST(strftime('%s','now') AS INTEGER)"

/**
 * The migration ladder: index `n` migrates the schema from version `n` to
 * `n + 1`, so a fresh database runs every step in order.
 */
const MIGRATIONS: readonly ((db: DatabaseSync) => void)[] = [
  /**
   * Initial schema (version 0 → 1).
   *
   * @param {DatabaseSync} db - the database to migrate.
   * @returns {void}
   */
  (db) => {
    db.exec(`
      CREATE TABLE auth_credentials (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        provider TEXT NOT NULL,
        credential_type TEXT NOT NULL,
        data TEXT NOT NULL,
        disabled_cause TEXT DEFAULT NULL,
        identity_key TEXT DEFAULT NULL,
        created_at INTEGER NOT NULL DEFAULT (${SQLITE_NOW_EPOCH}),
        updated_at INTEGER NOT NULL DEFAULT (${SQLITE_NOW_EPOCH})
      );
      CREATE INDEX idx_auth_provider ON auth_credentials(provider);
      CREATE INDEX idx_auth_provider_identity
        ON auth_credentials(provider, identity_key) WHERE identity_key IS NOT NULL;
      CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `)
  },
]

/**
 * Applies the migration step for the given schema version.
 *
 * @param {DatabaseSync} db - the database to migrate.
 * @param {number} version - the schema version to migrate FROM.
 * @returns {void}
 */
function applyMigration(db: DatabaseSync, version: number): void {
  const migration = MIGRATIONS[version]
  if (migration !== undefined) {
    migration(db)
  }
}

/**
 * Runs every migration step between the stored schema version and
 * {@link AUTH_SCHEMA_VERSION}; throws when the database is newer than this
 * build supports.
 *
 * @param {DatabaseSync} db - the open credential store database.
 * @returns {void}
 */
function migrateSchema(db: DatabaseSync): void {
  const row = db.prepare('SELECT version FROM auth_schema_version WHERE id = 1').get() as
    | { version: number }
    | undefined
  let version = row?.version ?? 0
  while (version < MIGRATIONS.length) {
    applyMigration(db, version)
    version += 1
    db.prepare(
      'INSERT INTO auth_schema_version (id, version) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET version = excluded.version',
    ).run(version)
  }
  if (version > AUTH_SCHEMA_VERSION) {
    throw new Error(
      `Credential store schema version ${version} is newer than supported ${AUTH_SCHEMA_VERSION}`,
    )
  }
}

export { AUTH_SCHEMA_VERSION, SQLITE_NOW_EPOCH, migrateSchema }
