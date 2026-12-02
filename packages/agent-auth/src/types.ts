/**
 * Credential types for the multi-account credential store (spec #21).
 *
 * Skimmed from oh-my-pi `packages/ai/src/auth/types.ts` (MIT): the stored
 * credential shapes and the stored-row wrapper. Everything
 * usage/health/broker/pool related was trimmed; upstream's storage-facade
 * snapshot shapes (`AuthCredentialEntry`/`AuthStorageData`) and the
 * refresh-reason tag have no moko callers and were dropped with the facade.
 */

/**
 * Stored API key credential. `source: "login"` marks keys entered through the
 * login UI (as opposed to imported), matching upstream's serialization.
 */
interface ApiKeyCredential {
  type: 'api_key'
  key: string
  source?: 'login'
}

interface OAuthCredential {
  type: 'oauth'
  refresh: string
  access: string
  /** Epoch milliseconds. */
  expires: number
  accountId?: string
  email?: string
  projectId?: string
  orgId?: string
  orgName?: string
  [key: string]: unknown
}

type AuthCredential = ApiKeyCredential | OAuthCredential

interface StoredAuthCredential {
  id: number
  provider: string
  credential: AuthCredential
  disabledCause: string | null
}

interface SerializedCredentialRecord {
  credentialType: 'api_key' | 'oauth'
  data: string
  identityKey: string | undefined
}

interface ActiveSelection {
  provider: string
  /** Internal credential row id (persistence/turn preparation only). */
  rowId: number
  model: string
}

export type {
  ActiveSelection,
  ApiKeyCredential,
  AuthCredential,
  OAuthCredential,
  SerializedCredentialRecord,
  StoredAuthCredential,
}
