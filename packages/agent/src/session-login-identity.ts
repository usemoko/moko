import type { OAuthCredential } from '@earendil-works/pi-ai'
import {
  applyAnthropicIdentity,
  applyCodexIdentity,
  applyKimiIdentity,
  resolveCredentialIdentityKey,
} from '@moko/agent-auth'

import type { SessionContext } from './session-types.js'

const ANTHROPIC = 'anthropic'
/** pi-ai's Kimi Coding provider id (RFC 8628 device-code subscription flow). */
const KIMI = 'kimi-coding'
/** pi-ai's OpenAI Codex provider id (ChatGPT Plus/Pro subscription). */
const OPENAI_CODEX = 'openai-codex'

/**
 * Identity-capture hooks applied to a fresh OAuth credential before it is
 * stored: the Anthropic bootstrap call fills account/org identity (pi-ai's
 * flow has no identity call of its own), Kimi's access-token JWT yields its
 * account id (`user_id`/`sub` claims, per upstream's KDL claim config), and
 * the vendored OpenAI Codex hook decodes the ChatGPT account/email/plan
 * from the access-token JWT (pi-ai's flow extracts only the workspace id);
 * other providers either embed identity in the token response or have no
 * public identity and stay identity-less (their account key is the
 * credential type).
 *
 * @param {string} provider - the provider id.
 * @param {OAuthCredential} credential - the freshly exchanged credential.
 * @returns {Promise<OAuthCredential>} the identity-enriched credential.
 */
function applyIdentityHook(
  provider: string,
  credential: OAuthCredential,
): Promise<OAuthCredential> {
  if (provider === ANTHROPIC) {
    return applyAnthropicIdentity(credential, 'login')
  }
  if (provider === KIMI) {
    return Promise.resolve(applyKimiIdentity(credential))
  }
  if (provider === OPENAI_CODEX) {
    return Promise.resolve(applyCodexIdentity(credential, 'login'))
  }
  return Promise.resolve(credential)
}

// Retire a provider's identity-less rows before an identity-less login
// lands. Identity-less OAuth rows (opaque access tokens) never match an
// upsert — matchesReplacementCredential requires an incoming identity key —
// and two identity-less rows are indistinguishable in every public surface
// (both key as the credential type), so a fresh login supersedes them
// rather than accumulating unreachable duplicates. Identity-keyed rows are
// untouched: a same-account re-login replaces in place through the store's
// normal upsert matching.
function retireIdentitylessRows(ctx: SessionContext, provider: string): void {
  for (const row of ctx.credentialStore.listAuthCredentials(provider)) {
    if (resolveCredentialIdentityKey(provider, row.credential) === undefined) {
      ctx.credentialStore.deleteAuthCredential(row.id, 'replaced by device login')
    }
  }
}

/**
 * Applies the provider's identity-capture hook to a fresh OAuth credential
 * and supersedes the provider's existing identity-less rows when the
 * enriched credential still carries no identity key (an identity-less
 * credential can never upsert-match, so a fresh login replaces rather than
 * accumulates).
 *
 * @param {SessionContext} ctx - the shared session state.
 * @param {string} provider - the provider id.
 * @param {OAuthCredential} credential - the freshly exchanged credential.
 * @returns {Promise<OAuthCredential>} the identity-enriched credential.
 */
async function applyOAuthIdentity(
  ctx: SessionContext,
  provider: string,
  credential: OAuthCredential,
): Promise<OAuthCredential> {
  const withIdentity = await applyIdentityHook(provider, credential)
  // An identity-less OAuth credential can never upsert-match an existing
  // row; supersede the provider's other identity-less rows first so
  // re-logins don't accumulate indistinguishable duplicates.
  if (resolveCredentialIdentityKey(provider, withIdentity) === undefined) {
    retireIdentitylessRows(ctx, provider)
  }
  return withIdentity
}

export { applyOAuthIdentity }
