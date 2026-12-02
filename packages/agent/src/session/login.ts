import type { Credential, Models, OAuthCredential } from '@earendil-works/pi-ai'
import { OAuthRefresher } from '@moko/agent-auth'
import type { AuthCredential, AuthCredentialStore } from '@moko/agent-auth'

import { findStoredRow, toProviderAccount } from './accounts.js'
import { applyOAuthIdentity } from './login-identity.js'
import { loginOptionsFor } from './login-options.js'
import { swapIntoSlot } from './turn.js'
import type { LoginOptions, ProviderAccount, SessionContext } from './types.js'

export type { LoginInteraction, LoginOptions } from './types.js'

function buildRefresher(deps: { models: Models; store: AuthCredentialStore }): OAuthRefresher {
  return new OAuthRefresher({
    store: deps.store,
    refresh: (row, signal) => {
      const oauth = deps.models.getProvider(row.provider)?.auth.oauth
      if (!oauth) {
        return Promise.reject(new Error(`Provider ${row.provider} has no OAuth refresh`))
      }
      return oauth.refresh(row.credential as OAuthCredential, signal)
    },
  })
}

async function storeLoginCredential(
  ctx: SessionContext,
  provider: string,
  credential: AuthCredential,
): Promise<ProviderAccount> {
  const rows = ctx.credentialStore.upsertAuthCredential(provider, credential)
  const stored = findStoredRow(rows, provider, credential)
  await swapIntoSlot(ctx, provider, stored.credential as Credential)
  return toProviderAccount(stored)
}

async function login(ctx: SessionContext, options: LoginOptions): Promise<ProviderAccount> {
  const { provider, authType, interaction } = options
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

async function logout(ctx: SessionContext, provider: string): Promise<void> {
  ctx.credentialStore.logoutProvider(provider)
  await ctx.models.logout(provider)
}

export { buildRefresher, login, logout }
