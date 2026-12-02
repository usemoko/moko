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

interface AuthRow {
  id: number
  provider: string
  credential_type: string
  data: string
  disabled_cause: string | null
  identity_key: string | null
}

function parseJson(data: string): unknown {
  try {
    return JSON.parse(data) as unknown
  } catch {
    return undefined
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function storesSerializedCredential(row: AuthRow, serialized: SerializedCredentialRecord): boolean {
  return (
    row.data === serialized.data &&
    row.credential_type === serialized.credentialType &&
    (row.identity_key ?? undefined) === serialized.identityKey
  )
}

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

function parseApiKeyPayload(parsed: Record<string, unknown>): AuthCredential | undefined {
  if (typeof parsed.key !== 'string') {
    return undefined
  }
  if (parsed.source === 'login') {
    return { type: 'api_key', key: parsed.key, source: 'login' }
  }
  return { type: 'api_key', key: parsed.key }
}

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
