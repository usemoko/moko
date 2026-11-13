/**
 * Multi-account provider auth for the moko agent harness (spec #21).
 *
 * Vendored-and-skimmed from oh-my-pi (github.com/can1357/oh-my-pi,
 * commit 84f5adc3bbfc0c2a7caecbad78b1b6eedf0a2939) under the MIT license —
 * see LICENSE.oh-my-pi. Skimmed scope: the credential store contract + SQLite
 * store on `node:sqlite`, identity resolution with the Anthropic
 * identity-capture hook, and the generic OAuth refresh engine. pi-ai stays
 * the dependency for OAuth login flows, provider factories, streaming, and
 * the model catalog; the active account's credential is swapped into pi-ai's
 * single credential slot at the start of each agent loop turn.
 */

export { ANTHROPIC_OAUTH_GRANT_TTL_MS } from './identity.js'
export {
  applyAnthropicIdentity,
  fetchAnthropicBootstrapIdentity,
  matchesReplacementCredential,
  normalizeIdentityKey,
  resolveCredentialIdentityKey,
} from './identity.js'
export type { AnthropicIdentity, FetchLike } from './identity.js'
export { OAuthRefresher, OAUTH_REFRESH_SKEW_MS, mergeRefreshedCredential } from './refresh.js'
export type { DefinitiveFailureListener, OAuthRefreshFn, RefreshOptions } from './refresh.js'
export type { AuthCredentialStore } from './store.js'
export {
  AUTH_SCHEMA_VERSION,
  createCredentialStore,
  credentialStorePath,
} from './sqlite-credential-store.js'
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
} from './types.js'
