/**
 * SQLite credential store for the multi-account credential store (spec #21).
 *
 * Skimmed from oh-my-pi `packages/ai/src/auth/sqlite-credential-store.ts`
 * (MIT): schema, version-gated migration ladder, (de)serialization, identity
 * keys, upsert/replace, and soft delete — trimmed of fleet telemetry,
 * cross-process change-revision triggers, refresh leases, and broker-mirror
 * machinery. The driver is ported from upstream's `bun:sqlite` to Node's
 * built-in `node:sqlite` (see ADR 0002): `DatabaseSync` for `Database`,
 * `exec` for multi-statement DDL, and explicit BEGIN/COMMIT transactions in
 * place of Bun's `db.transaction` helper.
 *
 * Custody: one row per provider account in `auth_credentials`, keyed by
 * `(provider, identity_key)`; the active model selection lives in a
 * `settings` row. The database is a plaintext file with owner-only (0600)
 * permissions at a platform app-data path, overridable through the
 * `MOKO_CREDENTIAL_STORE_PATH` environment variable so tests and local mode
 * never touch a real user database.
 */

import { chmodSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import {
  matchesReplacementCredential,
  normalizeIdentityKey,
  resolveCredentialIdentityKey,
} from './identity.js'
import type { AuthCredentialStore } from './store.js'
import type {
  ActiveSelection,
  AuthCredential,
  OAuthCredential,
  SerializedCredentialRecord,
  StoredAuthCredential,
} from './types.js'

/** Environment variable overriding the credential store database path. */
const CREDENTIAL_STORE_PATH_ENV = 'MOKO_CREDENTIAL_STORE_PATH'

const AUTH_SCHEMA_VERSION = 1
const SQLITE_NOW_EPOCH = "CAST(strftime('%s','now') AS INTEGER)"
const ACTIVE_SELECTION_SETTINGS_KEY = 'active_selection'
const DEFAULT_DISABLED_CAUSE = 'disabled'

/** One raw `auth_credentials` row as selected from the database. */
interface AuthRow {
  id: number
  provider: string
  credential_type: string
  data: string
  disabled_cause: string | null
  identity_key: string | null
}

/**
 * The migration ladder: index `n` migrates the schema from version `n` to
 * `n + 1`, so a fresh database runs every step in order. Version 1 is the
 * initial schema (upstream's 0→8 ladder is intentionally not inherited —
 * this package starts its own lineage, per spec #21).
 */
const MIGRATIONS: readonly ((db: DatabaseSync) => void)[] = [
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

/** The credential store database path: env override, else the platform default. */
function credentialStorePath(): string {
  const override = process.env[CREDENTIAL_STORE_PATH_ENV]
  if (override && override.trim().length > 0) {
    return override
  }
  return defaultCredentialStorePath()
}

function defaultCredentialStorePath(): string {
  switch (process.platform) {
    case 'darwin':
      return join(homedir(), 'Library', 'Application Support', 'moko', 'agent-auth.db')
    case 'win32':
      return join(
        process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'),
        'moko',
        'agent-auth.db',
      )
    default:
      return join(
        process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share'),
        'moko',
        'agent-auth.db',
      )
  }
}

/**
 * Whether a row already stores exactly the serialized record (skip-write
 * optimization: unchanged refreshes never touch `updated_at`).
 */
function storesSerializedCredential(row: AuthRow, serialized: SerializedCredentialRecord): boolean {
  return (
    row.data === serialized.data &&
    row.credential_type === serialized.credentialType &&
    (row.identity_key ?? null) === serialized.identityKey
  )
}

/** Serializes a credential into the row payload columns. */
function serializeCredential(
  provider: string,
  credential: AuthCredential,
): SerializedCredentialRecord {
  if (credential.type === 'api_key') {
    const data =
      credential.source === 'login'
        ? { key: credential.key, source: 'login' }
        : { key: credential.key }
    return { credentialType: 'api_key', data: JSON.stringify(data), identityKey: null }
  }
  const { type: _type, ...rest } = credential
  return {
    credentialType: 'oauth',
    data: JSON.stringify(rest),
    identityKey: resolveCredentialIdentityKey(provider, credential),
  }
}

/** Deserializes one row payload; null (never throws) on malformed data. */
function deserializeCredential(row: AuthRow): AuthCredential | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(row.data)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null
  }
  if (row.credential_type === 'api_key') {
    const data = parsed as Record<string, unknown>
    if (typeof data.key === 'string') {
      const source = data.source === 'login' ? 'login' : undefined
      return source
        ? { type: 'api_key', key: data.key, source }
        : { type: 'api_key', key: data.key }
    }
    return null
  }
  if (row.credential_type === 'oauth') {
    return { type: 'oauth', ...(parsed as Record<string, unknown>) } as OAuthCredential
  }
  return null
}

function toStoredAuthCredential(row: AuthRow): StoredAuthCredential | null {
  const credential = deserializeCredential(row)
  return credential
    ? { id: row.id, provider: row.provider, credential, disabledCause: row.disabled_cause }
    : null
}

/**
 * SQLite-backed {@link AuthCredentialStore} on `node:sqlite`.
 */
class SqliteCredentialStore implements AuthCredentialStore {
  readonly #db: DatabaseSync
  readonly #dbPath: string

  private constructor(db: DatabaseSync, dbPath: string) {
    this.#db = db
    this.#dbPath = dbPath
  }

  /**
   * Opens (creating if needed) the credential store at the resolved path and
   * runs the migration ladder to {@link AUTH_SCHEMA_VERSION}.
   *
   * @param {string} [dbPath] - explicit path (defaults to the env-overridden
   *   or platform app-data location).
   * @returns {SqliteCredentialStore} the open store.
   */
  static open(dbPath: string = credentialStorePath()): SqliteCredentialStore {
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
    return new SqliteCredentialStore(db, dbPath)
  }

  /** The database file path this store opened. */
  get path(): string {
    return this.#dbPath
  }

  listAuthCredentials(provider?: string): StoredAuthCredential[] {
    const rows = provider
      ? (this.#db
          .prepare(
            'SELECT id, provider, credential_type, data, disabled_cause, identity_key FROM auth_credentials WHERE provider = ? AND disabled_cause IS NULL ORDER BY id ASC',
          )
          .all(provider) as unknown as AuthRow[])
      : (this.#db
          .prepare(
            'SELECT id, provider, credential_type, data, disabled_cause, identity_key FROM auth_credentials WHERE disabled_cause IS NULL ORDER BY id ASC',
          )
          .all() as unknown as AuthRow[])
    return rows.flatMap((row) => {
      const stored = toStoredAuthCredential(row)
      return stored ? [stored] : []
    })
  }

  upsertAuthCredential(provider: string, credential: AuthCredential): StoredAuthCredential[] {
    const serialized = serializeCredential(provider, credential)
    return this.#transaction(() => {
      if (credential.type === 'oauth') {
        // An OAuth login supersedes API-key rows for the same provider.
        this.#softDeleteByProvider(provider, 'api_key', 'replaced by oauth login')
      }
      const rows = this.#activeRows(provider)
      const matches = rows.filter((row) =>
        matchesReplacementCredential(
          provider,
          deserializeCredential(row),
          normalizeIdentityKey(row.identity_key),
          credential,
        ),
      )
      const [first, ...extras] = matches
      if (first) {
        this.#updateRow(first, serialized)
        for (const extra of extras) {
          this.#softDeleteRow(extra.id, 'replaced by newer credential')
        }
      } else {
        this.#insertRow(provider, serialized)
      }
      return this.listAuthCredentials(provider)
    })
  }

  replaceAuthCredentials(provider: string, credentials: AuthCredential[]): StoredAuthCredential[] {
    return this.#transaction(() => {
      const remaining = new Map<number, AuthRow>(
        this.#activeRows(provider).map((row) => [row.id, row]),
      )
      for (const credential of credentials) {
        const serialized = serializeCredential(provider, credential)
        const match = [...remaining.values()].find((row) =>
          matchesReplacementCredential(
            provider,
            deserializeCredential(row),
            normalizeIdentityKey(row.identity_key),
            credential,
          ),
        )
        if (match) {
          this.#updateRow(match, serialized)
          remaining.delete(match.id)
        } else {
          this.#insertRow(provider, serialized)
        }
      }
      for (const row of remaining.values()) {
        this.#softDeleteRow(row.id, 'replaced by newer credential')
      }
      return this.listAuthCredentials(provider)
    })
  }

  updateAuthCredential(id: number, credential: AuthCredential): StoredAuthCredential {
    const row = this.#rowById(id)
    if (!row || row.disabled_cause !== null) {
      throw new Error(`No active credential row ${id}`)
    }
    this.#updateRow(row, serializeCredential(row.provider, credential))
    const refreshedRow = this.#rowById(id)
    const updated = refreshedRow ? toStoredAuthCredential(refreshedRow) : null
    if (!updated) {
      throw new Error(`Credential row ${id} is unparseable`)
    }
    return updated
  }

  deleteAuthCredential(id: number, disabledCause: string): boolean {
    const result = this.#db
      .prepare(
        `UPDATE auth_credentials SET disabled_cause = ?, updated_at = ${SQLITE_NOW_EPOCH} WHERE id = ? AND disabled_cause IS NULL`,
      )
      .run(disabledCause.trim() || DEFAULT_DISABLED_CAUSE, id)
    return result.changes > 0
  }

  deleteAuthCredentials(provider: string, disabledCause: string): void {
    this.#db
      .prepare(
        `UPDATE auth_credentials SET disabled_cause = ?, updated_at = ${SQLITE_NOW_EPOCH} WHERE provider = ? AND disabled_cause IS NULL`,
      )
      .run(disabledCause.trim() || DEFAULT_DISABLED_CAUSE, provider)
  }

  getActiveSelection(): ActiveSelection | undefined {
    const row = this.#db
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get(ACTIVE_SELECTION_SETTINGS_KEY) as { value: string } | undefined
    if (!row) {
      return undefined
    }
    try {
      const parsed: unknown = JSON.parse(row.value)
      if (typeof parsed !== 'object' || parsed === null) return undefined
      const selection = parsed as Record<string, unknown>
      if (
        typeof selection.provider === 'string' &&
        typeof selection.accountId === 'number' &&
        typeof selection.model === 'string'
      ) {
        return {
          provider: selection.provider,
          accountId: selection.accountId,
          model: selection.model,
        }
      }
      return undefined
    } catch {
      return undefined
    }
  }

  setActiveSelection(selection: ActiveSelection): void {
    this.#db
      .prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      )
      .run(ACTIVE_SELECTION_SETTINGS_KEY, JSON.stringify(selection))
  }

  close(): void {
    this.#db.close()
  }

  #activeRows(provider: string): AuthRow[] {
    return this.#db
      .prepare(
        'SELECT id, provider, credential_type, data, disabled_cause, identity_key FROM auth_credentials WHERE provider = ? AND disabled_cause IS NULL ORDER BY id ASC',
      )
      .all(provider) as unknown as AuthRow[]
  }

  #rowById(id: number): AuthRow | undefined {
    return this.#db
      .prepare(
        'SELECT id, provider, credential_type, data, disabled_cause, identity_key FROM auth_credentials WHERE id = ?',
      )
      .get(id) as AuthRow | undefined
  }

  #insertRow(provider: string, serialized: SerializedCredentialRecord): void {
    this.#db
      .prepare(
        `INSERT INTO auth_credentials (provider, credential_type, data, identity_key, created_at, updated_at) VALUES (?, ?, ?, ?, ${SQLITE_NOW_EPOCH}, ${SQLITE_NOW_EPOCH})`,
      )
      .run(provider, serialized.credentialType, serialized.data, serialized.identityKey)
  }

  #updateRow(row: AuthRow, serialized: SerializedCredentialRecord): void {
    if (storesSerializedCredential(row, serialized)) {
      return
    }
    this.#db
      .prepare(
        `UPDATE auth_credentials SET credential_type = ?, data = ?, identity_key = ?, updated_at = ${SQLITE_NOW_EPOCH} WHERE id = ?`,
      )
      .run(serialized.credentialType, serialized.data, serialized.identityKey, row.id)
  }

  #softDeleteRow(id: number, cause: string): void {
    this.#db
      .prepare(
        `UPDATE auth_credentials SET disabled_cause = ?, updated_at = ${SQLITE_NOW_EPOCH} WHERE id = ? AND disabled_cause IS NULL`,
      )
      .run(cause, id)
  }

  #softDeleteByProvider(provider: string, credentialType: string, cause: string): void {
    this.#db
      .prepare(
        `UPDATE auth_credentials SET disabled_cause = ?, updated_at = ${SQLITE_NOW_EPOCH} WHERE provider = ? AND credential_type = ? AND disabled_cause IS NULL`,
      )
      .run(cause, provider, credentialType)
  }

  #transaction<T>(fn: () => T): T {
    this.#db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.#db.exec('COMMIT')
      return result
    } catch (error) {
      this.#db.exec('ROLLBACK')
      throw error
    }
  }
}

function migrateSchema(db: DatabaseSync): void {
  const row = db.prepare('SELECT version FROM auth_schema_version WHERE id = 1').get() as
    | { version: number }
    | undefined
  let version = row?.version ?? 0
  while (version < MIGRATIONS.length) {
    const migration = MIGRATIONS[version]
    if (!migration) break
    migration(db)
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

/**
 * Opens the SQLite credential store (spec #21). The database path comes from
 * the `MOKO_CREDENTIAL_STORE_PATH` environment variable when set, else the
 * platform app-data directory; the file is created with owner-only (0600)
 * permissions.
 *
 * @param {string} [dbPath] - explicit path override (tests, local mode).
 * @returns {AuthCredentialStore} the open store.
 */
function createCredentialStore(dbPath?: string): AuthCredentialStore {
  return SqliteCredentialStore.open(dbPath)
}

export { createCredentialStore, credentialStorePath, AUTH_SCHEMA_VERSION }
export type { AuthCredentialStore } from './store.js'
