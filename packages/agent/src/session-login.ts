import type { AuthPrompt, Credential, Models, OAuthCredential } from '@earendil-works/pi-ai'
import { applyAnthropicIdentity, applyCodexIdentity, OAuthRefresher } from '@moko/agent-auth'
import type { AuthCredential, AuthCredentialStore } from '@moko/agent-auth'

import { findStoredRow, toProviderAccount } from './session-accounts.js'
import { swapIntoSlot } from './session-turn.js'
import type { ProviderAccount, ReLoginAccount, SessionContext } from './session-types.js'

const ANTHROPIC = 'anthropic'
const OPENAI_CODEX = 'openai-codex'

/** The login surface a provider's auth method is driven with. */
interface LoginInteraction {
  signal?: AbortSignal
  prompt: (prompt: AuthPrompt) => Promise<string>
  notify: (event: unknown) => void
}

/**
 * Identity-capture hooks applied to a fresh OAuth credential before it is
 * stored: the Anthropic bootstrap call fills account/org identity (pi-ai's
 * flow has no identity call of its own) and the vendored OpenAI Codex hook
 * decodes the ChatGPT account/email/plan from the access-token JWT (pi-ai's
 * flow extracts only the workspace id); other providers either embed
 * identity in the token response or have no public identity and stay
 * identity-less (their account key is the credential type).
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
  if (provider === OPENAI_CODEX) {
    return Promise.resolve(applyCodexIdentity(credential, 'login'))
  }
  return Promise.resolve(credential)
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
 * @param {string} provider - the provider id.
 * @param {'oauth' | 'api_key'} authType - the login kind to run.
 * @param {LoginInteraction} interaction - pi's login interaction surface.
 * @returns {Promise<ProviderAccount>} the logged-in account.
 */
async function login(
  ctx: SessionContext,
  provider: string,
  authType: 'oauth' | 'api_key',
  interaction: LoginInteraction,
): Promise<ProviderAccount> {
  const credential = await ctx.models.login(provider, authType, interaction)
  if (authType === 'api_key') {
    if (credential.type !== 'api_key') {
      throw new Error('API-key login did not produce an API-key credential')
    }
    return storeLoginCredential(ctx, provider, { ...credential, source: 'login' })
  }
  if (credential.type !== 'oauth') {
    throw new Error('OAuth login did not produce an OAuth credential')
  }
  const withIdentity = await applyIdentityHook(provider, credential)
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
export type { LoginInteraction }
