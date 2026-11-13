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
 * Signs out of the provider: drops the sidecar's accounts for it (the
 * credential store rows) and clears local auth state.
 *
 * @param {string} provider - the provider id to sign out of.
 * @returns {Promise<void>}
 */
async function signOutAgent(provider: string): Promise<void> {
  abortPendingLogin()
  await request('/auth/logout', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider }),
  }).catch(() => {})
  setAgentAuthState({
    status: 'logged-out',
    accounts: [],
    reLogin: [],
    models: [],
  })
}

export { restoreAgentSession, signOutAgent }
