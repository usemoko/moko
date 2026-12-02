/**
 * Raw `auth_credentials` row access for the SQLite credential store
 * (spec #21): the SELECT/INSERT/UPDATE statements shared by the store's
 * transactional writes. Skimmed from oh-my-pi's row statements in
 * `packages/ai/src/auth/sqlite-credential-store.ts` (MIT), including the
 * skip-write optimization (`storesSerializedCredential`) that keeps
 * unchanged refreshes from touching `updated_at`. Soft deletes set
 * `disabled_cause` so history and audit trails survive.
 */

import type { DatabaseSync, SQLInputValue } from 'node:sqlite'

import type { SerializedCredentialRecord } from '../types.js'
import { SQLITE_NOW_EPOCH } from './migrations.js'
import { storesSerializedCredential } from './serde.js'
import type { AuthRow } from './serde.js'

const IDENTITY_KEY_ABSENT: SQLInputValue = undefined as unknown as SQLInputValue

const SELECT_ROW_COLUMNS =
  'SELECT id, provider, credential_type, data, disabled_cause, identity_key'

function listActiveCredentialRows(db: DatabaseSync, provider: string): AuthRow[] {
  return db
    .prepare(
      `${SELECT_ROW_COLUMNS} FROM auth_credentials WHERE provider = ? AND disabled_cause IS NULL ORDER BY id ASC`,
    )
    .all(provider) as unknown as AuthRow[]
}

function findCredentialRow(db: DatabaseSync, id: number): AuthRow | undefined {
  return db.prepare(`${SELECT_ROW_COLUMNS} FROM auth_credentials WHERE id = ?`).get(id) as
    | AuthRow
    | undefined
}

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

function softDeleteCredential(db: DatabaseSync, id: number, cause: string): boolean {
  const result = db
    .prepare(
      `UPDATE auth_credentials SET disabled_cause = ?, updated_at = ${SQLITE_NOW_EPOCH} WHERE id = ? AND disabled_cause IS NULL`,
    )
    .run(cause, id)
  return result.changes > 0
}

function softDeleteCredentialRow(db: DatabaseSync, id: number, cause: string): void {
  softDeleteCredential(db, id, cause)
}

function listDisabledCredentialRows(db: DatabaseSync, provider?: string): AuthRow[] {
  if (provider !== undefined) {
    return db
      .prepare(
        `${SELECT_ROW_COLUMNS} FROM auth_credentials WHERE provider = ? AND disabled_cause IS NOT NULL ORDER BY id ASC`,
      )
      .all(provider) as unknown as AuthRow[]
  }
  return db
    .prepare(
      `${SELECT_ROW_COLUMNS} FROM auth_credentials WHERE disabled_cause IS NOT NULL ORDER BY id ASC`,
    )
    .all() as unknown as AuthRow[]
}

/**
 * Hard-deletes one credential row by id (used to drop resolved re-login
 * entries so a stale in-flight refresh cannot re-surface them).
 *
 * @param {DatabaseSync} db - the credential store database.
 * @param {number} id - the credential row id.
 * @returns {void}
 */
function hardDeleteCredential(db: DatabaseSync, id: number): void {
  db.prepare('DELETE FROM auth_credentials WHERE id = ?').run(id)
}

export {
  findCredentialRow,
  hardDeleteCredential,
  insertCredentialRow,
  listActiveCredentialRows,
  listDisabledCredentialRows,
  softDeleteCredential,
  softDeleteCredentialRow,
  updateCredentialRow,
}
