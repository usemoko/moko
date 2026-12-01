import type { Credential, Models, OAuthCredential } from '@earendil-works/pi-ai'
import { OAuthRefresher } from '@moko/agent-auth'
import type { AuthCredential, AuthCredentialStore } from '@moko/agent-auth'

import { findStoredRow, toProviderAccount } from './accounts.js'
import { applyOAuthIdentity } from './login-identity.js'
import { loginOptionsFor } from './login-options.js'
import { swapIntoSlot } from './turn.js'
import type { LoginOptions, ProviderAccount, ReLoginAccount, SessionContext } from './types.js'

export type { LoginInteraction, LoginOptions } from './types.js'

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

// Clears the re-login entries a successful login resolves: the same
// provider's entry for this account's identity email. Entries for other
// accounts stay reported — a re-authenticated account must not silence
// unrelated disabled accounts (an entry without an email matches only an
// identity-less re-authentication of the same provider).
function clearResolvedReLoginEntries(
  ctx: SessionContext,
  provider: string,
  credential: AuthCredential,
): void {
  const email = credential.type === 'oauth' ? credential.email?.trim().toLowerCase() : undefined
  for (let index = ctx.reLogin.length - 1; index >= 0; index -= 1) {
    const entry = ctx.reLogin[index]
    if (entry === undefined || entry.provider !== provider) {
      continue
    }
    if (entry.email?.trim().toLowerCase() !== email) {
      continue
    }
    ctx.reLogin.splice(index, 1)
  }
}

// Stores the freshly logged-in credential as a provider account and returns
// its public descriptor; pi-ai's slot copy is rewritten with the stored
// (identity-enriched) credential so both sides agree. Only the resolved
// account's re-login entries clear — sibling accounts stay reported.
async function storeLoginCredential(
  ctx: SessionContext,
  provider: string,
  credential: AuthCredential,
): Promise<ProviderAccount> {
  const rows = ctx.credentialStore.upsertAuthCredential(provider, credential)
  const stored = findStoredRow(rows, provider, credential)
  await swapIntoSlot(ctx, provider, stored.credential as Credential)
  clearResolvedReLoginEntries(ctx, provider, stored.credential)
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
  // Sign in with ChatGPT (the `openai` provider's OAuth) needs moko's
  // persisted agent host id + agent name; every other provider gets no
  // options and behaves exactly as before.
  const credential = await ctx.models.login(
    provider,
    authType,
    interaction,
    loginOptionsFor(provider),
  )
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
  const withIdentity = await applyOAuthIdentity(ctx, provider, credential)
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
