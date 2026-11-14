import { abortPendingLogin } from './agent-auth-login'
import { refreshAgentAuth } from './agent-auth-refresh'
import { request } from './agent-auth-sidecar'
import { setAgentAuthState } from './agent-auth-state'

/**
 * App-start wiring for provider auth (spec #21, tickets #25/#26): the
 * sidecar owns the credential store, so bootstrap is a single status fetch —
 * no keychain reads, no credential injection, no rotation mirror. Idempotent
 * and best-effort: the app must start cleanly when the sidecar is not up
 * yet (the login flow retries implicitly).
 */

let restored = false

/**
 * Fetches the auth status (accounts, re-login state, active selection) and
 * the picker catalog from the sidecar and publishes them as auth state.
 * Call once from bootstrap.
 *
 * @returns {Promise<void>}
 */
async function restoreAgentSession(): Promise<void> {
  if (restored) {
    return
  }
  restored = true
  // Sidecar unreachable (e.g. not launched yet): stay 'unknown'; the login
  // flow surfaces its own error when the user acts.
  await refreshAgentAuth()
}

/**
 * Signs out of one provider, or every provider when no id is supplied.
 * Drops the sidecar's credential rows and clears local auth state.
 *
 * @param {string} [provider] - the provider id to sign out of.
 * @returns {Promise<void>}
 */
async function signOutAgent(provider?: string): Promise<void> {
  abortPendingLogin()
  await request('/auth/logout', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: provider === undefined ? undefined : JSON.stringify({ provider }),
  }).catch(() => {})
  setAgentAuthState({
    status: 'logged-out',
    accounts: [],
    reLogin: [],
    models: [],
  })
}

/**
 * Removes one provider account by its public key: the sidecar drops the
 * account's credential row, re-homes the active selection when it pointed
 * at the removed account, and the remaining accounts stay signed in. The
 * API key itself never reaches the gui — accounts are referenced by their
 * public key.
 *
 * @param {string} provider - the account's provider id.
 * @param {string} account - the account's public key.
 * @returns {Promise<void>}
 */
async function removeAgentAccount(provider: string, account: string): Promise<void> {
  await request('/auth/accounts/delete', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider, account }),
  })
  await refreshAgentAuth()
}

export { removeAgentAccount, restoreAgentSession, signOutAgent }
