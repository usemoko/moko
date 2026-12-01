/**
 * SQLite credential store for the multi-account credential store (spec #21).
 *
 * Skimmed from oh-my-pi `packages/ai/src/auth/sqlite-credential-store.ts`
 * (MIT): transactional writes, identity-keyed upsert/replace, and soft
 * delete — trimmed of fleet telemetry, cross-process change-revision
 * triggers, refresh leases, and broker-mirror machinery. The driver is
 * ported from upstream's `bun:sqlite` to Node's built-in `node:sqlite`
 * (see ADR 0002): `DatabaseSync` for `Database`, `exec` for multi-statement
 * DDL, and explicit BEGIN/COMMIT transactions in place of Bun's
 * `db.transaction` helper. Supporting modules: path resolution in
 * `credential-store-path.ts`, database setup in `credential-database.ts`,
 * row (de)serialization in `credential-serde.ts`, raw row SQL in
 * `credential-rows.ts`, the active selection in `credential-settings.ts`,
 * and the migration ladder in `credential-migrations.ts`.
 *
 * Custody: one row per provider account in `auth_credentials`, keyed by
 * `(provider, identity_key)`; the active model selection lives in a
 * `settings` row. The database is a plaintext file with owner-only (0600)
 * permissions at a platform app-data path.
 */

import type { DatabaseSync } from 'node:sqlite'

import { prepareCredentialDatabase } from '../credential/database.js'
import {
  isReLoginDisabledCause,
  toReLoginAccount,
  type ReLoginAccount,
} from '../credential/re-login.js'
import {
  applyReplacement,
  isReplacementRow,
  replaceOne,
  softDeleteRemaining,
} from '../credential/replacement.js'
import {
  hardDeleteCredential,
  findCredentialRow,
  listActiveCredentialRows,
  listDisabledCredentialRows,
  softDeleteCredential,
  updateCredentialRow,
} from '../credential/rows.js'
import { serializeCredential, toStoredAuthCredential } from '../credential/serde.js'
import type { AuthRow } from '../credential/serde.js'
import {
  clearActiveSelection as clearPersistedActiveSelection,
  isGroundingBlocked,
  markGroundingBlocked,
  readActiveSelection,
  writeActiveSelection,
} from '../credential/settings.js'
import { credentialStorePath } from '../credential/store-path.js'
import type { AuthCredentialStore } from '../store.js'
import type { ActiveSelection, AuthCredential, StoredAuthCredential } from '../types.js'

const DEFAULT_DISABLED_CAUSE = 'disabled'

/**
 * SQLite-backed {@link AuthCredentialStore} on `node:sqlite`.
 */
class SqliteCredentialStore implements AuthCredentialStore {
  readonly #db: DatabaseSync
  readonly #dbPath: string

  /**
   * Creates a store over an open database.
   *
   * @param {DatabaseSync} db - the open database handle.
   * @param {string} dbPath - the database file path.
   */
  private constructor(db: DatabaseSync, dbPath: string) {
    this.#db = db
    this.#dbPath = dbPath
  }

  /**
   * Opens (creating if needed) the credential store at the resolved path and
   * runs the migration ladder to the supported schema version.
   *
   * @param {string} [dbPath] - explicit path (defaults to the env-overridden
   *   or platform app-data location).
   * @returns {SqliteCredentialStore} the open store.
   */
  static open(dbPath: string = credentialStorePath()): SqliteCredentialStore {
    const db = prepareCredentialDatabase(dbPath)
    return new SqliteCredentialStore(db, dbPath)
  }

  /**
   * The database file path this store opened.
   *
   * @returns {string} the database file path.
   */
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
      return stored === undefined ? [] : [stored]
    })
  }

  listReLoginAccounts(): ReLoginAccount[] {
    return listDisabledCredentialRows(this.#db).flatMap((row) => {
      const entry = toReLoginAccount(row)
      return entry === undefined ? [] : [entry]
    })
  }

  upsertAuthCredential(provider: string, credential: AuthCredential): StoredAuthCredential[] {
    const serialized = serializeCredential(provider, credential)
    return this.#transaction(() => {
      const matches = listActiveCredentialRows(this.#db, provider).filter((row) =>
        isReplacementRow(row, provider, credential),
      )
      applyReplacement(this.#db, { matches, provider, serialized })
      // OAuth re-login resolves only the matching public identity; API-key
      // upserts never clear OAuth re-login prompts.
      if (credential.type === 'oauth') {
        this.#clearReLoginIdentity(provider, serialized.identityKey)
      }
      return this.listAuthCredentials(provider)
    })
  }

  replaceAuthCredentials(provider: string, credentials: AuthCredential[]): StoredAuthCredential[] {
    return this.#transaction(() => {
      const remaining = new Map<number, AuthRow>(
        listActiveCredentialRows(this.#db, provider).map((row) => [row.id, row]),
      )
      for (const credential of credentials) {
        replaceOne(this.#db, { remaining, provider, credential })
      }
      softDeleteRemaining(this.#db, remaining)
      return this.listAuthCredentials(provider)
    })
  }

  updateAuthCredential(id: number, credential: AuthCredential): StoredAuthCredential {
    const row = findCredentialRow(this.#db, id)
    if (row === undefined || row.disabled_cause !== null) {
      throw new Error(`No active credential row ${id}`)
    }
    updateCredentialRow(this.#db, row, serializeCredential(row.provider, credential))
    const refreshedRow = findCredentialRow(this.#db, id)
    const updated = refreshedRow === undefined ? undefined : toStoredAuthCredential(refreshedRow)
    if (updated === undefined) {
      throw new Error(`Credential row ${id} is unparseable`)
    }
    return updated
  }

  deleteAuthCredential(id: number, disabledCause: string): boolean {
    return softDeleteCredential(this.#db, id, disabledCause.trim() || DEFAULT_DISABLED_CAUSE)
  }

  logoutProvider(provider: string): void {
    this.#db.prepare('DELETE FROM auth_credentials WHERE provider = ?').run(provider)
  }

  getActiveSelection(): ActiveSelection | undefined {
    return readActiveSelection(this.#db)
  }

  setActiveSelection(selection: ActiveSelection): void {
    writeActiveSelection(this.#db, selection)
  }

  clearActiveSelection(): void {
    clearPersistedActiveSelection(this.#db)
  }

  markGroundingIneligible(provider: string, accountKey: string): void {
    markGroundingBlocked(this.#db, provider, accountKey)
  }

  isGroundingIneligible(provider: string, accountKey: string): boolean {
    return isGroundingBlocked(this.#db, provider, accountKey)
  }

  close(): void {
    this.#db.close()
  }

  /**
   * Hard-deletes definitive re-login rows for one provider whose
   * `identity_key` matches the successful OAuth upsert (both null = the
   * identity-less slot). Runs inside the caller's transaction.
   *
   * @param {string} provider - the provider id.
   * @param {string | undefined} identityKey - the upserted identity key.
   * @returns {void}
   */
  #clearReLoginIdentity(provider: string, identityKey: string | undefined): void {
    const targetKey = identityKey ?? null
    for (const row of listDisabledCredentialRows(this.#db, provider)) {
      if (!isReLoginDisabledCause(row.disabled_cause)) {
        continue
      }
      if ((row.identity_key ?? null) !== targetKey) {
        continue
      }
      hardDeleteCredential(this.#db, row.id)
    }
  }

  /**
   * Runs `fn` inside a BEGIN IMMEDIATE/COMMIT transaction, rolling back on
   * error.
   *
   * @param {() => T} fn - the work to run transactionally.
   * @returns {T} the work result.
   */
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

export { AUTH_SCHEMA_VERSION } from '../credential/migrations.js'
export { credentialStorePath } from '../credential/store-path.js'
export { createCredentialStore }
export { type AuthCredentialStore } from '../store.js'
