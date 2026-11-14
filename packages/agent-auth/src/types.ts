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

/** Stored OAuth token and provider account identity. */
interface OAuthCredential {
  type: 'oauth'
  refresh: string
  access: string
  /** Epoch milliseconds. */
  expires: number
  /** Provider account id, when the provider exposes one. */
  accountId?: string
  /** Lower-cased account email, when the provider exposes one. */
  email?: string
  projectId?: string
  /** Organization/workspace id the token draws limits from (login-time only). */
  orgId?: string
  /** Organization display name, when known (login-time only). */
  orgName?: string
  [key: string]: unknown
}

/** Stored API-key or OAuth credential for one provider account. */
type AuthCredential = ApiKeyCredential | OAuthCredential

/** Auth credential with database row ID for updates/deletes. */
interface StoredAuthCredential {
  id: number
  provider: string
  credential: AuthCredential
  disabledCause: string | null
}

/** The serialized shape of one credential row's payload columns. */
interface SerializedCredentialRecord {
  credentialType: 'api_key' | 'oauth'
  /** JSON payload. */
  data: string
  /** Identity key, or undefined (bound as SQL NULL) for identity-less rows. */
  identityKey: string | undefined
}

/**
 * The global (provider, account, model) triple applied to the next turn of
 * any conversation (the *active model selection*). Owned by the sidecar,
 * persisted in the store's settings row. `rowId` is the credential row id
 * the selection resolves to: an internal persistence handle for turn
 * preparation, never a public account reference — public surfaces (the
 * sidecar's HTTP DTOs) reference accounts by their account key.
 */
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
