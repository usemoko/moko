import type { Credential, Models, OAuthCredential } from '@earendil-works/pi-ai'
import {
  applyAnthropicIdentity,
  applyCodexIdentity,
  applyKimiIdentity,
  OAuthRefresher,
  resolveCredentialIdentityKey,
} from '@moko/agent-auth'
import type { AuthCredential, AuthCredentialStore } from '@moko/agent-auth'

import { findStoredRow, toProviderAccount } from './session-accounts.js'
import { swapIntoSlot } from './session-turn.js'
import type {
  LoginOptions,
  ProviderAccount,
  ReLoginAccount,
  SessionContext,
} from './session-types.js'

const ANTHROPIC = 'anthropic'
/** pi-ai's Kimi Coding provider id (RFC 8628 device-code subscription flow). */
const KIMI = 'kimi-coding'
/** pi-ai's OpenAI Codex provider id (ChatGPT Plus/Pro subscription). */
const OPENAI_CODEX = 'openai-codex'

export type { LoginInteraction, LoginOptions } from './session-types.js'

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

// The session's OAuth refresher: refreshes through pi's provider OAuth and
// reports definitive failures (invalid_grant) into the re-login list.
function buildRefresher(deps: {
  models: Models
  store: AuthCredentialStore
  reLogin: ReLoginAccount[]
}): OAuthRefresher {
  return new OAuthRefresher({
    store: deps.store,
    refresh: (row, signal) => {
      const oauth = deps.models.getProvider(row.provider)?.auth.oauth
      if (!oauth) {
        return Promise.reject(new Error(`Provider ${row.provider} has no OAuth refresh`))
      }
      // pi-ai's OAuthCredential is structurally our OAuthCredential (type,
      // refresh, access, expires plus an open index signature).
      return oauth.refresh(row.credential as OAuthCredential, signal)
    },
    onDefinitiveFailure: (row, cause) => {
      const { credential } = row
      deps.reLogin.push({
        provider: row.provider,
        ...(credential.type === 'oauth' && credential.email ? { email: credential.email } : {}),
        ...(credential.type === 'oauth' && credential.orgName
          ? { orgName: credential.orgName }
          : {}),
        cause,
      })
    },
  })
}

// Stores the freshly logged-in credential as a provider account and returns
// its public descriptor; pi-ai's slot copy is rewritten with the stored
// (identity-enriched) credential so both sides agree.
async function storeLoginCredential(
  ctx: SessionContext,
  provider: string,
  credential: AuthCredential,
): Promise<ProviderAccount> {
  const rows = ctx.credentialStore.upsertAuthCredential(provider, credential)
  const stored = findStoredRow(rows, provider, credential)
  await swapIntoSlot(ctx, provider, stored.credential as Credential)
  ctx.reLogin.length = 0
  return toProviderAccount(stored)
}

/**
 * Runs pi's login for the provider's auth type and stores the result as a
 * provider account. OAuth credentials pass through the provider's
 * identity-capture hook first; API keys are stored as entered. Repeating
 * the flow adds a distinct identity-keyed account; the same identity
 * replaces its row in place (the store's upsert contract).
 *
 * @param {SessionContext} ctx - the shared session state.
 * @param {LoginOptions} options - the login request: the provider, the
 *   auth kind to run, and pi's login interaction surface.
 * @returns {Promise<ProviderAccount>} the logged-in account.
 */
async function login(ctx: SessionContext, options: LoginOptions): Promise<ProviderAccount> {
  const { provider, authType, interaction } = options
  const credential = await ctx.models.login(provider, authType, interaction)
  if (authType === 'api_key') {
    if (
      credential.type !== 'api_key' ||
      typeof credential.key !== 'string' ||
      credential.key.length === 0
    ) {
      throw new Error('API-key login did not produce an API-key credential with a key')
    }
    return storeLoginCredential(ctx, provider, {
      type: 'api_key',
      key: credential.key,
      source: 'login',
    })
  }
  if (credential.type !== 'oauth') {
    throw new Error('OAuth login did not produce an OAuth credential')
  }
  const withIdentity = await applyIdentityHook(provider, credential)
  // An identity-less OAuth credential can never upsert-match an existing
  // row; supersede the provider's other identity-less rows first so
  // re-logins don't accumulate indistinguishable duplicates.
  if (resolveCredentialIdentityKey(provider, withIdentity) === undefined) {
    retireIdentitylessRows(ctx, provider)
  }
  return storeLoginCredential(ctx, provider, withIdentity)
}

/**
 * Drops every account of one provider (its credential-store rows and
 * pi-ai's slot copy). Callers removing a single account use
 * {@link deleteAccount}; this is the sign-out-of-the-provider primitive.
 *
 * @param {SessionContext} ctx - the shared session state.
 * @param {string} provider - the provider id.
 * @returns {Promise<void>}
 */
async function logout(ctx: SessionContext, provider: string): Promise<void> {
  ctx.credentialStore.deleteAuthCredentials(provider, 'logout')
  await ctx.models.logout(provider)
  ctx.reLogin.length = 0
}

export { buildRefresher, login, logout }
