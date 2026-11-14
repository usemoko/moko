/**
 * Multi-account provider auth for the moko agent harness (spec #21).
 *
 * Vendored-and-skimmed from oh-my-pi (github.com/can1357/oh-my-pi,
 * commit 84f5adc3bbfc0c2a7caecbad78b1b6eedf0a2939) under the MIT license —
 * see LICENSE.oh-my-pi. Skimmed scope: the credential store contract + SQLite
 * store on `node:sqlite`, identity resolution with the Anthropic, Kimi,
 * and OpenAI Codex identity-capture hooks, the Kimi fingerprint headers,
 * and the generic OAuth refresh engine. pi-ai stays the dependency for
 * OAuth login flows, provider factories, streaming, and the model catalog;
 * the active
 * account's credential is swapped into pi-ai's single credential slot at
 * the start of each agent loop turn.
 */

export {
  ANTHROPIC_OAUTH_GRANT_TTL_MS,
  applyAnthropicIdentity,
  fetchAnthropicBootstrapIdentity,
  type AnthropicIdentity,
  type FetchLike,
} from './anthropic-identity.js'
export {
  applyCodexIdentity,
  CODEX_JWT_CLAIM_PATH,
  CODEX_JWT_PROFILE_CLAIM,
  decodeCodexJwt,
  extractCodexIdentity,
  type CodexIdentity,
} from './codex-identity.js'
export {
  normalizeIdentityKey,
  resolveCredentialIdentityKey,
  credentialAccountKey,
} from './identity.js'
export { applyKimiIdentity, decodeJwt } from './kimi-identity.js'
export type { KimiTokenClaims } from './kimi-identity.js'
export {
  DEVICE_ID_FILENAME,
  getKimiCommonHeaders,
  installKimiFingerprintFetch,
  KIMI_CLI_VERSION,
} from './kimi-fingerprint.js'
export { matchesReplacementCredential, type CredentialReplacement } from './replacement.js'
export {
  mergeRefreshedCredential,
  OAuthRefresher,
  OAUTH_REFRESH_SKEW_MS,
  type DefinitiveFailureListener,
  type OAuthRefreshFn,
  type RefreshOptions,
} from './refresh.js'
export { type AuthCredentialStore } from './store.js'
export {
  AUTH_SCHEMA_VERSION,
  createCredentialStore,
  credentialStorePath,
} from './sqlite-credential-store.js'
export {
  type ActiveSelection,
  type ApiKeyCredential,
  type AuthCredential,
  type AuthCredentialEntry,
  type AuthStorageData,
  type OAuthCredential,
  type OAuthRefreshReason,
  type SerializedCredentialRecord,
  type StoredAuthCredential,
} from './types.js'
