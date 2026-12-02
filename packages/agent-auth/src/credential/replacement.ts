/**
 * Replacement writes for the credential store (spec #21).
 *
 * Derived from oh-my-pi `packages/ai/src/auth/sqlite-credential-store.ts`
 * (MIT): the upsert/replace-all write flow — matching one incoming
 * credential against the provider's active rows, updating the claimed row
 * in place, soft-deleting superseded duplicate matches, and inserting when
 * nothing matched. Extracted from `sqlite-credential-store.ts` to keep the
 * store class within line limits.
 *
 * A deliberate divergence from upstream: oh-my-pi's upsert soft-deletes a
 * provider's API-key rows when an OAuth login lands. That supersession is
 * not vendored — an OAuth login must never disturb an unrelated API-key
 * account of the same provider (spec #29 mixed accounts): replacement
 * claims only the same OAuth identity. A fresh identity-less OAuth login
 * supersedes the provider's other identity-less rows through the sidecar's
 * login path (`retireIdentitylessRows`, which see), never through here.
 */

import type { DatabaseSync } from 'node:sqlite'

import { normalizeIdentityKey } from '../identity.js'
import { matchesReplacementCredential } from '../replacement.js'
import type { AuthCredential, SerializedCredentialRecord } from '../types.js'
import { insertCredentialRow, softDeleteCredentialRow, updateCredentialRow } from './rows.js'
import { deserializeCredential, serializeCredential } from './serde.js'
import type { AuthRow } from './serde.js'

function isReplacementRow(row: AuthRow, provider: string, credential: AuthCredential): boolean {
  return matchesReplacementCredential({
    provider,
    existing: deserializeCredential(row),
    existingIdentityKey: normalizeIdentityKey(row.identity_key),
    incoming: credential,
  })
}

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

function softDeleteRemaining(db: DatabaseSync, remaining: Map<number, AuthRow>): void {
  for (const row of remaining.values()) {
    softDeleteCredentialRow(db, row.id, 'replaced by newer credential')
  }
}

export { applyReplacement, isReplacementRow, replaceOne, softDeleteRemaining }
