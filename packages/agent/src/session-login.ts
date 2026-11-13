import type { AuthPrompt, Credential, Models, OAuthCredential } from '@earendil-works/pi-ai'
import { applyAnthropicIdentity, applyCodexIdentity, OAuthRefresher } from '@moko/agent-auth'
import type { AuthCredentialStore, StoredAuthCredential } from '@moko/agent-auth'

import { storedOauthRow, toProviderAccount } from './session-accounts.js'
import { swapIntoSlot } from './session-turn.js'
import type { ProviderAccount, ReLoginAccount, SessionContext } from './session-types.js'

// The OAuth-capable providers (pi-ai's provider ids), and their login-time
// identity hooks: Anthropic's after-exchange bootstrap call, OpenAI Codex's
// vendored JWT claim decode. pi-ai's flows cover the wire protocols; the
// identity capture is vendored from oh-my-pi (spec #21).
const PROVIDER_IDENTITIES: Record<
  string,
  (credential: OAuthCredential) => OAuthCredential | Promise<OAuthCredential>
> = {
  anthropic: (credential) => applyAnthropicIdentity(credential, 'login'),
  'openai-codex': (credential) => applyCodexIdentity(credential, 'login'),
}

// The session's OAuth refresher: refreshes through pi's per-provider OAuth
// (dispatched on the stored row's provider) and reports definitive failures
// (invalid_grant) into the re-login list.
function buildRefresher(deps: {
  models: Models
  store: AuthCredentialStore
  reLogin: ReLoginAccount[]
}): OAuthRefresher {
  return new OAuthRefresher({
    store: deps.store,
    refresh: (row: StoredAuthCredential, signal) => {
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

// Run pi's stock OAuth login for the provider, capture the account identity
// through the provider's hook, and upsert the result into the credential
// store as a provider account.
async function login(
  ctx: SessionContext,
  provider: string,
  interaction: {
    signal?: AbortSignal
    prompt: (prompt: AuthPrompt) => Promise<string>
    notify: (event: unknown) => void
  },
): Promise<ProviderAccount> {
  const identity = PROVIDER_IDENTITIES[provider]
  if (!identity || !ctx.models.getProvider(provider)?.auth.oauth) {
    throw new Error(`Unknown OAuth provider: ${provider}`)
  }
  const credential = await ctx.models.login(provider, 'oauth', interaction)
  if (credential.type !== 'oauth') {
    throw new Error('OAuth login did not produce an OAuth credential')
  }
  const withIdentity = await identity(credential as OAuthCredential)
  const rows = ctx.credentialStore.upsertAuthCredential(provider, withIdentity)
  const stored = storedOauthRow(rows)
  // pi-ai already persisted the raw login credential into its slot;
  // rewrite it with the identity-enriched copy so both sides agree.
  await swapIntoSlot(ctx, provider, withIdentity as Credential)
  // The fresh login clears that provider's re-login state (other providers
  // keep theirs).
  ctx.reLogin.splice(
    0,
    ctx.reLogin.length,
    ...ctx.reLogin.filter((entry) => entry.provider !== provider),
  )
  return toProviderAccount(stored)
}

// Drop all accounts for the provider and pi-ai's slot copy.
async function logout(ctx: SessionContext, provider: string): Promise<void> {
  ctx.credentialStore.deleteAuthCredentials(provider, 'logout')
  await ctx.models.logout(provider)
  ctx.reLogin.splice(
    0,
    ctx.reLogin.length,
    ...ctx.reLogin.filter((entry) => entry.provider !== provider),
  )
}

export { buildRefresher, login, logout }
