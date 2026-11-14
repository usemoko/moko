/**
 * Replacement writes for the credential store (spec #21).
 *
 * Helpers backing `SqliteCredentialStore`'s upsert/replace-all flows: the
 * OAuth-login supersede of API-key rows, matching one incoming credential
 * against active rows, and applying the claimed-row update (soft-deleting
 * extras). Extracted from `sqlite-credential-store.ts` to keep the store
 * class within line limits.
 */

import type { DatabaseSync } from 'node:sqlite'

import {
  insertCredentialRow,
  softDeleteCredentialRow,
  softDeleteProviderCredentialRows,
  updateCredentialRow,
} from './credential-rows.js'
import { deserializeCredential, serializeCredential } from './credential-serde.js'
import type { AuthRow } from './credential-serde.js'
import { normalizeIdentityKey } from './identity.js'
import { matchesReplacementCredential } from './replacement.js'
import type { AuthCredential, SerializedCredentialRecord } from './types.js'

/**
 * An OAuth login supersedes API-key rows for the same provider.
 *
 * @param {DatabaseSync} db - the open database handle.
 * @param {string} provider - the provider id.
 * @param {AuthCredential} credential - the incoming credential.
 * @returns {void}
 */
function supersedeApiKeysOnOAuthLogin(
  db: DatabaseSync,
  provider: string,
  credential: AuthCredential,
): void {
  if (credential.type === 'oauth') {
    softDeleteProviderCredentialRows(db, {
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
function isReplacementRow(row: AuthRow, provider: string, credential: AuthCredential): boolean {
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
 * @param {DatabaseSync} db - the open database handle.
 * @param {object} replacement - the claimed rows and payload.
 * @param {AuthRow[]} replacement.matches - the active rows claimed by the incoming credential.
 * @param {string} replacement.provider - the provider id.
 * @param {SerializedCredentialRecord} replacement.serialized - the incoming row payload.
 * @returns {void}
 */
function applyReplacement(
  db: DatabaseSync,
  replacement: {
    matches: AuthRow[]
    provider: string
    serialized: SerializedCredentialRecord
  },
): void {
  const { matches, provider, serialized } = replacement
  const [first, ...extras] = matches
  if (first === undefined) {
    insertCredentialRow(db, provider, serialized)
  } else {
    updateCredentialRow(db, first, serialized)
    for (const extra of extras) {
      softDeleteCredentialRow(db, extra.id, 'replaced by newer credential')
    }
  }
}

/**
 * Matches one incoming credential against the remaining rows: updates the
 * claimed row, or inserts when nothing matched.
 *
 * @param {DatabaseSync} db - the open database handle.
 * @param {object} replacement - the match inputs.
 * @param {Map<number, AuthRow>} replacement.remaining - the not-yet-matched active rows.
 * @param {string} replacement.provider - the provider id.
 * @param {AuthCredential} replacement.credential - one incoming credential.
 * @returns {void}
 */
function replaceOne(
  db: DatabaseSync,
  replacement: {
    remaining: Map<number, AuthRow>
    provider: string
    credential: AuthCredential
  },
): void {
  const { remaining, provider, credential } = replacement
  const serialized = serializeCredential(provider, credential)
  const match = [...remaining.values()].find((row) => isReplacementRow(row, provider, credential))
  if (match === undefined) {
    insertCredentialRow(db, provider, serialized)
    return
  }
  updateCredentialRow(db, match, serialized)
  remaining.delete(match.id)
}

/**
 * Soft-deletes every row a replace-all left unmatched.
 *
 * @param {DatabaseSync} db - the open database handle.
 * @param {Map<number, AuthRow>} remaining - the unmatched active rows.
 * @returns {void}
 */
function softDeleteRemaining(db: DatabaseSync, remaining: Map<number, AuthRow>): void {
  for (const row of remaining.values()) {
    softDeleteCredentialRow(db, row.id, 'replaced by newer credential')
  }
}

export {
  applyReplacement,
  isReplacementRow,
  replaceOne,
  softDeleteRemaining,
  supersedeApiKeysOnOAuthLogin,
}
