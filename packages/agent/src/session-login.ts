import type { AuthPrompt, Credential, Models, OAuthCredential } from '@earendil-works/pi-ai'
import {
  applyAnthropicIdentity,
  applyKimiIdentity,
  OAuthRefresher,
  resolveCredentialIdentityKey,
} from '@moko/agent-auth'
import type { AuthCredentialStore } from '@moko/agent-auth'

import { storedOauthRow, toProviderAccount } from './session-accounts.js'
import { swapIntoSlot } from './session-turn.js'
import type { ProviderAccount, ReLoginAccount, SessionContext } from './session-types.js'

const ANTHROPIC = 'anthropic'
/** pi-ai's Kimi Coding provider id (RFC 8628 device-code subscription flow). */
const KIMI = 'kimi-coding'

/** The login interaction shape the routes layer bridges over SSE. */
interface LoginInteraction {
  signal?: AbortSignal
  prompt: (prompt: AuthPrompt) => Promise<string>
  notify: (event: unknown) => void
}

// The session's OAuth refresher: dispatches to the owning provider's pi-ai
// refresh (so Kimi rotations hit Kimi's token endpoint) and reports
// definitive failures (invalid_grant) into the re-login list.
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

// Run pi's stock Anthropic OAuth login, capture the account/org identity,
// and upsert the result into the credential store as a provider account.
async function loginAnthropic(
  ctx: SessionContext,
  interaction: LoginInteraction,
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

// Retire a provider's identity-less rows before a device login lands.
// Kimi accounts can be identity-less (opaque access tokens carry no
// decodable account id), and two identity-less rows are indistinguishable
// in every public surface (both key as the credential type) — a fresh
// login therefore supersedes them rather than accumulating unreachable
// duplicates. Identity-keyed rows are untouched: a same-account re-login
// replaces in place through the store's normal upsert matching.
function retireIdentitylessRows(ctx: SessionContext, provider: string): void {
  for (const row of ctx.credentialStore.listAuthCredentials(provider)) {
    if (resolveCredentialIdentityKey(provider, row.credential) === undefined) {
      ctx.credentialStore.deleteAuthCredential(row.id, 'replaced by device login')
    }
  }
}

// Run pi's stock Kimi device-code OAuth login, capture the account identity
// from the access token's claims, and store the result as a provider
// account. The device-code events (user code, verification URI) reach the
// gui through the interaction's notify callback; aborting the interaction
// signal cancels the token poll.
async function loginKimi(
  ctx: SessionContext,
  interaction: LoginInteraction,
): Promise<ProviderAccount> {
  const credential = await ctx.models.login(KIMI, 'oauth', interaction)
  if (credential.type !== 'oauth') {
    throw new Error('OAuth login did not produce an OAuth credential')
  }
  const withIdentity = applyKimiIdentity(credential)
  retireIdentitylessRows(ctx, KIMI)
  const rows = ctx.credentialStore.upsertAuthCredential(KIMI, withIdentity)
  const stored = storedOauthRow(rows)
  // pi-ai already persisted the raw login credential into its slot;
  // rewrite it with the identity-enriched copy so both sides agree.
  await swapIntoSlot(ctx, KIMI, withIdentity as Credential)
  ctx.reLogin.length = 0
  return toProviderAccount(stored)
}

/**
 * Run pi's stock OAuth login for a registered provider and upsert the
 * result into the credential store as a provider account. Supported day-one
 * providers: anthropic (browser OAuth) and kimi-coding (RFC 8628 device
 * code). Both carry their vendored identity capture: Anthropic's bootstrap
 * call and Kimi's access-token claim decode, respectively.
 *
 * @param {SessionContext} ctx - the session context.
 * @param {string} provider - the pi-ai provider id to log in to.
 * @param {LoginInteraction} interaction - the SSE-bridged login interaction.
 * @returns {Promise<ProviderAccount>} the logged-in account.
 */
async function login(
  ctx: SessionContext,
  provider: string,
  interaction: LoginInteraction,
): Promise<ProviderAccount> {
  if (provider === KIMI) {
    return loginKimi(ctx, interaction)
  }
  if (provider !== ANTHROPIC) {
    return Promise.reject(new Error(`Provider ${provider} does not support OAuth login`))
  }
  return loginAnthropic(ctx, interaction)
}

// Drop accounts and pi-ai's slot copy: for one provider when given (the
// gui's per-provider sign-out), else for every provider with stored
// accounts (sign out entirely).
async function logout(ctx: SessionContext, provider?: string): Promise<void> {
  const providers =
    provider !== undefined
      ? [provider]
      : [...new Set(ctx.credentialStore.listAuthCredentials().map((row) => row.provider))]
  await Promise.all(
    providers.map(async (id) => {
      ctx.credentialStore.deleteAuthCredentials(id, 'logout')
      await ctx.models.logout(id)
    }),
  )
  ctx.reLogin.length = 0
}

export { buildRefresher, login, logout }
