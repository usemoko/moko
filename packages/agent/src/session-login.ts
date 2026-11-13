import type { AuthPrompt, Credential, Models, OAuthCredential } from '@earendil-works/pi-ai'
import { applyAnthropicIdentity, OAuthRefresher } from '@moko/agent-auth'
import type { AuthCredentialStore } from '@moko/agent-auth'

import { storedOauthRow, toProviderAccount } from './session-accounts.js'
import { swapIntoSlot } from './session-turn.js'
import type { ProviderAccount, ReLoginAccount, SessionContext } from './session-types.js'

const ANTHROPIC = 'anthropic'

// The session's OAuth refresher: refreshes through pi's provider OAuth and
// reports definitive failures (invalid_grant) into the re-login list.
function buildRefresher(deps: {
  models: Models
  store: AuthCredentialStore
  reLogin: ReLoginAccount[]
}): OAuthRefresher {
  return new OAuthRefresher({
    store: deps.store,
    refresh: (credential, signal) => {
      const oauth = deps.models.getProvider(ANTHROPIC)?.auth.oauth
      if (!oauth) {
        return Promise.reject(new Error(`Provider ${ANTHROPIC} has no OAuth refresh`))
      }
      // pi-ai's OAuthCredential is structurally our OAuthCredential (type,
      // refresh, access, expires plus an open index signature).
      return oauth.refresh(credential as OAuthCredential, signal)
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

// Run pi's stock Anthropic OAuth login, capture the account/org identity,
// and upsert the result into the credential store as a provider account.
async function login(
  ctx: SessionContext,
  interaction: {
    signal?: AbortSignal
    prompt: (prompt: AuthPrompt) => Promise<string>
    notify: (event: unknown) => void
  },
): Promise<ProviderAccount> {
  const credential = await ctx.models.login(ANTHROPIC, 'oauth', interaction)
  if (credential.type !== 'oauth') {
    throw new Error('OAuth login did not produce an OAuth credential')
  }
  const withIdentity = await applyAnthropicIdentity(credential, 'login')
  const rows = ctx.credentialStore.upsertAuthCredential(ANTHROPIC, withIdentity)
  const stored = storedOauthRow(rows)
  // pi-ai already persisted the raw login credential into its slot;
  // rewrite it with the identity-enriched copy so both sides agree.
  await swapIntoSlot(ctx, ANTHROPIC, withIdentity as Credential)
  ctx.reLogin.length = 0
  return toProviderAccount(stored)
}

// Drop all accounts for the signed-in provider and pi-ai's slot copy.
async function logout(ctx: SessionContext): Promise<void> {
  ctx.credentialStore.deleteAuthCredentials(ANTHROPIC, 'logout')
  await ctx.models.logout(ANTHROPIC)
  ctx.reLogin.length = 0
}

export { buildRefresher, login, logout }
