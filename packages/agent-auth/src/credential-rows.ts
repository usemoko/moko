/**
 * Raw `auth_credentials` row access for the SQLite credential store
 * (spec #21): the SELECT/INSERT/UPDATE statements shared by the store's
 * transactional writes. Soft deletes set `disabled_cause` so history and
 * audit trails survive.
 */

import type { DatabaseSync, SQLInputValue } from 'node:sqlite'

import { SQLITE_NOW_EPOCH } from './credential-migrations.js'
import { storesSerializedCredential } from './credential-serde.js'
import type { AuthRow } from './credential-serde.js'
import type { SerializedCredentialRecord } from './types.js'

/**
 * Bind sentinel for identity-less rows: node:sqlite converts an `undefined`
 * anonymous parameter to SQL NULL, so this preserves the prior
 * `identityKey ?? null` persistence without a null literal. The cast only
 * satisfies the SQLInputValue parameter type; the runtime value stays
 * `undefined`.
 */
const IDENTITY_KEY_ABSENT: SQLInputValue = undefined as unknown as SQLInputValue

const SELECT_ROW_COLUMNS =
  'SELECT id, provider, credential_type, data, disabled_cause, identity_key'

/**
 * Active (not soft-disabled) rows of one provider, in insertion order.
 *
 * @param {DatabaseSync} db - the credential store database.
 * @param {string} provider - the provider id.
 * @returns {AuthRow[]} the provider's active rows.
 */
function listActiveCredentialRows(db: DatabaseSync, provider: string): AuthRow[] {
  return db
    .prepare(
      `${SELECT_ROW_COLUMNS} FROM auth_credentials WHERE provider = ? AND disabled_cause IS NULL ORDER BY id ASC`,
    )
    .all(provider) as unknown as AuthRow[]
}

/**
 * One row by id, whatever its soft-delete state.
 *
 * @param {DatabaseSync} db - the credential store database.
 * @param {number} id - the credential row id.
 * @returns {AuthRow | undefined} the row, when it exists.
 */
function findCredentialRow(db: DatabaseSync, id: number): AuthRow | undefined {
  return db.prepare(`${SELECT_ROW_COLUMNS} FROM auth_credentials WHERE id = ?`).get(id) as
    | AuthRow
    | undefined
}

/**
 * Inserts one credential row.
 *
 * @param {DatabaseSync} db - the credential store database.
 * @param {string} provider - the provider id.
 * @param {SerializedCredentialRecord} serialized - the row payload columns.
 * @returns {void}
 */
function insertCredentialRow(
  db: DatabaseSync,
  provider: string,
  serialized: SerializedCredentialRecord,
): void {
  db.prepare(
    `INSERT INTO auth_credentials (provider, credential_type, data, identity_key, created_at, updated_at) VALUES (?, ?, ?, ?, ${SQLITE_NOW_EPOCH}, ${SQLITE_NOW_EPOCH})`,
  ).run(
    provider,
    serialized.credentialType,
    serialized.data,
    serialized.identityKey ?? IDENTITY_KEY_ABSENT,
  )
}

/**
 * Updates one row in place, skipping the write entirely when no column
 * would change (unchanged refreshes never touch `updated_at`).
 *
 * @param {DatabaseSync} db - the credential store database.
 * @param {AuthRow} row - the stored row to update.
 * @param {SerializedCredentialRecord} serialized - the new payload columns.
 * @returns {void}
 */
function updateCredentialRow(
  db: DatabaseSync,
  row: AuthRow,
  serialized: SerializedCredentialRecord,
): void {
  if (storesSerializedCredential(row, serialized)) {
    return
  }
  db.prepare(
    `UPDATE auth_credentials SET credential_type = ?, data = ?, identity_key = ?, updated_at = ${SQLITE_NOW_EPOCH} WHERE id = ?`,
  ).run(
    serialized.credentialType,
    serialized.data,
    serialized.identityKey ?? IDENTITY_KEY_ABSENT,
    row.id,
  )
}

/**
 * Soft-deletes one active row.
 *
 * @param {DatabaseSync} db - the credential store database.
 * @param {number} id - the credential row id.
 * @param {string} cause - the disable cause recorded on the row.
 * @returns {void}
 */
function softDeleteCredentialRow(db: DatabaseSync, id: number, cause: string): void {
  db.prepare(
    `UPDATE auth_credentials SET disabled_cause = ?, updated_at = ${SQLITE_NOW_EPOCH} WHERE id = ? AND disabled_cause IS NULL`,
  ).run(cause, id)
}

/**
 * Soft-deletes one active row by id; returns whether a row was disabled.
 *
 * @param {DatabaseSync} db - the credential store database.
 * @param {number} id - the credential row id.
 * @param {string} cause - the disable cause recorded on the row.
 * @returns {boolean} true when an active row was soft-deleted.
 */
function softDeleteCredential(db: DatabaseSync, id: number, cause: string): boolean {
  const result = db
    .prepare(
      `UPDATE auth_credentials SET disabled_cause = ?, updated_at = ${SQLITE_NOW_EPOCH} WHERE id = ? AND disabled_cause IS NULL`,
    )
    .run(cause, id)
  return result.changes > 0
}

/**
 * Soft-deletes all active rows of one provider; empty causes fall back to a
 * generic disabled cause.
 *
 * @param {DatabaseSync} db - the credential store database.
 * @param {string} provider - the provider id.
 * @param {string} cause - the disable cause recorded on the rows.
 * @returns {void}
 */
function softDeleteProviderCredentials(db: DatabaseSync, provider: string, cause: string): void {
  db.prepare(
    `UPDATE auth_credentials SET disabled_cause = ?, updated_at = ${SQLITE_NOW_EPOCH} WHERE provider = ? AND disabled_cause IS NULL`,
  ).run(cause, provider)
}

/** A provider + credential-type soft-delete request. */
interface ProviderCredentialSoftDelete {
  provider: string
  credentialType: string
  cause: string
}

/**
 * Soft-deletes all active rows of one provider and credential type.
 *
 * @param {DatabaseSync} db - the credential store database.
 * @param {ProviderCredentialSoftDelete} deletion - the provider, credential type, and cause.
 * @returns {void}
 */
function softDeleteProviderCredentialRows(
  db: DatabaseSync,
  deletion: ProviderCredentialSoftDelete,
): void {
  db.prepare(
    `UPDATE auth_credentials SET disabled_cause = ?, updated_at = ${SQLITE_NOW_EPOCH} WHERE provider = ? AND credential_type = ? AND disabled_cause IS NULL`,
  ).run(deletion.cause, deletion.provider, deletion.credentialType)
}

export {
  findCredentialRow,
  insertCredentialRow,
  listActiveCredentialRows,
  softDeleteCredential,
  softDeleteCredentialRow,
  softDeleteProviderCredentialRows,
  softDeleteProviderCredentials,
  updateCredentialRow,
  type ProviderCredentialSoftDelete,
}
