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

import { prepareCredentialDatabase } from './credential-database.js'
import {
  findCredentialRow,
  insertCredentialRow,
  listActiveCredentialRows,
  softDeleteCredential,
  softDeleteCredentialRow,
  softDeleteProviderCredentialRows,
  softDeleteProviderCredentials,
  updateCredentialRow,
} from './credential-rows.js'
import {
  deserializeCredential,
  serializeCredential,
  toStoredAuthCredential,
} from './credential-serde.js'
import type { AuthRow } from './credential-serde.js'
import {
  clearActiveSelection as clearPersistedActiveSelection,
  readActiveSelection,
  writeActiveSelection,
} from './credential-settings.js'
import { credentialStorePath } from './credential-store-path.js'
import { normalizeIdentityKey } from './identity.js'
import { matchesReplacementCredential } from './replacement.js'
import type { AuthCredentialStore } from './store.js'
import type {
  ActiveSelection,
  AuthCredential,
  SerializedCredentialRecord,
  StoredAuthCredential,
} from './types.js'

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

  upsertAuthCredential(provider: string, credential: AuthCredential): StoredAuthCredential[] {
    const serialized = serializeCredential(provider, credential)
    return this.#transaction(() => {
      this.#supersedeApiKeysOnOAuthLogin(provider, credential)
      const matches = listActiveCredentialRows(this.#db, provider).filter((row) =>
        this.#isReplacement(row, provider, credential),
      )
      this.#applyReplacement(matches, provider, serialized)
      return this.listAuthCredentials(provider)
    })
  }

  replaceAuthCredentials(provider: string, credentials: AuthCredential[]): StoredAuthCredential[] {
    return this.#transaction(() => {
      const remaining = new Map<number, AuthRow>(
        listActiveCredentialRows(this.#db, provider).map((row) => [row.id, row]),
      )
      for (const credential of credentials) {
        this.#replaceOne(remaining, provider, credential)
      }
      this.#softDeleteRemaining(remaining)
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

  deleteAuthCredentials(provider: string, disabledCause: string): void {
    softDeleteProviderCredentials(
      this.#db,
      provider,
      disabledCause.trim() || DEFAULT_DISABLED_CAUSE,
    )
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

  close(): void {
    this.#db.close()
  }

  /**
   * An OAuth login supersedes API-key rows for the same provider.
   *
   * @param {string} provider - the provider id.
   * @param {AuthCredential} credential - the incoming credential.
   * @returns {void}
   */
  #supersedeApiKeysOnOAuthLogin(provider: string, credential: AuthCredential): void {
    if (credential.type === 'oauth') {
      softDeleteProviderCredentialRows(this.#db, {
        provider,
        credentialType: 'api_key',
        cause: 'replaced by oauth login',
      })
    }
  }

  /**
   * Whether one active row is claimed by the incoming credential.
   *
   * @param {AuthRow} row - the active stored row.
   * @param {string} provider - the provider id.
   * @param {AuthCredential} credential - the incoming credential.
   * @returns {boolean} true when the incoming credential replaces the row.
   */
  #isReplacement(row: AuthRow, provider: string, credential: AuthCredential): boolean {
    return matchesReplacementCredential({
      provider,
      existing: deserializeCredential(row),
      existingIdentityKey: normalizeIdentityKey(row.identity_key),
      incoming: credential,
    })
  }

  /**
   * Updates the claimed row in place and soft-deletes extra matches, or
   * inserts a new row when nothing matched.
   *
   * @param {AuthRow[]} matches - the active rows claimed by the incoming credential.
   * @param {string} provider - the provider id.
   * @param {SerializedCredentialRecord} serialized - the incoming row payload.
   * @returns {void}
   */
  #applyReplacement(
    matches: AuthRow[],
    provider: string,
    serialized: SerializedCredentialRecord,
  ): void {
    const [first, ...extras] = matches
    if (first === undefined) {
      insertCredentialRow(this.#db, provider, serialized)
    } else {
      updateCredentialRow(this.#db, first, serialized)
      for (const extra of extras) {
        softDeleteCredentialRow(this.#db, extra.id, 'replaced by newer credential')
      }
    }
  }

  /**
   * Matches one incoming credential against the remaining rows: updates the
   * claimed row, or inserts when nothing matched.
   *
   * @param {Map<number, AuthRow>} remaining - the not-yet-matched active rows.
   * @param {string} provider - the provider id.
   * @param {AuthCredential} credential - one incoming credential.
   * @returns {void}
   */
  #replaceOne(remaining: Map<number, AuthRow>, provider: string, credential: AuthCredential): void {
    const serialized = serializeCredential(provider, credential)
    const match = [...remaining.values()].find((row) =>
      this.#isReplacement(row, provider, credential),
    )
    if (match === undefined) {
      insertCredentialRow(this.#db, provider, serialized)
      return
    }
    updateCredentialRow(this.#db, match, serialized)
    remaining.delete(match.id)
  }

  /**
   * Soft-deletes every row a replace-all left unmatched.
   *
   * @param {Map<number, AuthRow>} remaining - the unmatched active rows.
   * @returns {void}
   */
  #softDeleteRemaining(remaining: Map<number, AuthRow>): void {
    for (const row of remaining.values()) {
      softDeleteCredentialRow(this.#db, row.id, 'replaced by newer credential')
    }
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

export { AUTH_SCHEMA_VERSION } from './credential-migrations.js'
export { credentialStorePath } from './credential-store-path.js'
export { createCredentialStore }
export { type AuthCredentialStore } from './store.js'
