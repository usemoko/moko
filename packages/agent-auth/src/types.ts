/**
 * Credential types for the multi-account credential store (spec #21).
 *
 * Skimmed from oh-my-pi `packages/ai/src/auth/types.ts` (MIT): the stored
 * credential shapes, the stored-row wrapper, and the refresh-reason tag.
 * Everything usage/health/broker/pool related was trimmed.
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

/** One or more credentials configured for a provider. */
type AuthCredentialEntry = AuthCredential | AuthCredential[]

/** Provider-to-credential snapshot returned by a storage facade. */
type AuthStorageData = Record<string, AuthCredentialEntry>

/** Why a refresh was requested (trimmed of upstream's pool/lease reasons). */
type OAuthRefreshReason = 'expired' | 'pre-expiry' | 'rejected' | 'manual' | 'login' | 'unknown'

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
 * persisted in the store's settings row.
 */
interface ActiveSelection {
  provider: string
  /** Row id of the provider account in `auth_credentials`. */
  accountId: number
  model: string
}

export type {
  ActiveSelection,
  ApiKeyCredential,
  AuthCredential,
  AuthCredentialEntry,
  AuthStorageData,
  OAuthCredential,
  OAuthRefreshReason,
  SerializedCredentialRecord,
  StoredAuthCredential,
}
