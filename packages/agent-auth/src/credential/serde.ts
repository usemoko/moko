/**
 * Credential row (de)serialization for the SQLite store (spec #21).
 *
 * Skimmed from oh-my-pi `packages/ai/src/auth/sqlite-credential-store.ts`
 * (MIT): the row payload columns and their JSON (de)serialization.
 * Deserialization never throws: malformed rows come back `undefined` so a
 * single corrupt row cannot wedge listing.
 */

import { resolveCredentialIdentityKey } from '../identity.js'
import type {
  AuthCredential,
  OAuthCredential,
  SerializedCredentialRecord,
  StoredAuthCredential,
} from '../types.js'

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
 * Parses a JSON payload, returning `undefined` instead of throwing.
 *
 * @param {string} data - the raw JSON payload.
 * @returns {unknown} the parsed value, or undefined on malformed JSON.
 */
function parseJson(data: string): unknown {
  try {
    return JSON.parse(data) as unknown
  } catch {
    return undefined
  }
}

/**
 * Whether a parsed payload is a plain object (not null, not an array).
 *
 * @param {unknown} value - the parsed payload.
 * @returns {value is Record<string, unknown>} true for a plain object payload.
 */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Whether a row already stores exactly the serialized record (skip-write
 * optimization: unchanged refreshes never touch `updated_at`).
 *
 * @param {AuthRow} row - the stored row.
 * @param {SerializedCredentialRecord} serialized - the candidate payload columns.
 * @returns {boolean} true when no column would change.
 */
function storesSerializedCredential(row: AuthRow, serialized: SerializedCredentialRecord): boolean {
  return (
    row.data === serialized.data &&
    row.credential_type === serialized.credentialType &&
    (row.identity_key ?? undefined) === serialized.identityKey
  )
}

/**
 * Serializes a credential into the row payload columns. The identity key is
 * recomputed here (never read back from the request) so extraction and
 * matching stay in lockstep.
 *
 * @param {string} provider - the provider id.
 * @param {AuthCredential} credential - the credential to serialize.
 * @returns {SerializedCredentialRecord} the row payload columns.
 */
function serializeCredential(
  provider: string,
  credential: AuthCredential,
): SerializedCredentialRecord {
  if (credential.type === 'api_key') {
    const data =
      credential.source === 'login'
        ? { key: credential.key, source: 'login' }
        : { key: credential.key }
    return { credentialType: 'api_key', data: JSON.stringify(data), identityKey: undefined }
  }
  const { type: _type, ...rest } = credential
  return {
    credentialType: 'oauth',
    data: JSON.stringify(rest),
    identityKey: resolveCredentialIdentityKey(provider, credential),
  }
}

/**
 * Deserializes an API-key row payload; `undefined` when the key is missing.
 *
 * @param {Record<string, unknown>} parsed - the parsed payload object.
 * @returns {AuthCredential | undefined} the API-key credential, if valid.
 */
function parseApiKeyPayload(parsed: Record<string, unknown>): AuthCredential | undefined {
  if (typeof parsed.key !== 'string') {
    return undefined
  }
  if (parsed.source === 'login') {
    return { type: 'api_key', key: parsed.key, source: 'login' }
  }
  return { type: 'api_key', key: parsed.key }
}

/**
 * Deserializes one row payload; `undefined` (never throws) on malformed
 * data.
 *
 * @param {AuthRow} row - the raw stored row.
 * @returns {AuthCredential | undefined} the credential, if parseable.
 */
function deserializeCredential(row: AuthRow): AuthCredential | undefined {
  const parsed: unknown = parseJson(row.data)
  if (!isPlainRecord(parsed)) {
    return undefined
  }
  if (row.credential_type === 'api_key') {
    return parseApiKeyPayload(parsed)
  }
  if (row.credential_type === 'oauth') {
    return { type: 'oauth', ...parsed } as OAuthCredential
  }
  return undefined
}

/**
 * Wraps a raw row as a stored credential; `undefined` on malformed data.
 *
 * @param {AuthRow} row - the raw stored row.
 * @returns {StoredAuthCredential | undefined} the stored credential, if parseable.
 */
function toStoredAuthCredential(row: AuthRow): StoredAuthCredential | undefined {
  const credential = deserializeCredential(row)
  if (credential === undefined) {
    return undefined
  }
  return { id: row.id, provider: row.provider, credential, disabledCause: row.disabled_cause }
}

export {
  deserializeCredential,
  isPlainRecord,
  parseJson,
  serializeCredential,
  storesSerializedCredential,
  toStoredAuthCredential,
}
export type { AuthRow }
