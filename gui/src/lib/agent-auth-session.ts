import { abortPendingLogin } from './agent-auth-login'
import { request } from './agent-auth-sidecar'
import { setAgentAuthState } from './agent-auth-state'
import type { AgentAuthStatus } from './agent-auth-state'

/**
 * App-start wiring for provider auth (spec #21, ticket #25): the sidecar
 * owns the credential store, so bootstrap is a single status fetch — no
 * keychain reads, no credential injection, no rotation mirror. Idempotent
 * and best-effort: the app must start cleanly when the sidecar is not up
 * yet (the login flow retries implicitly).
 */

let restored = false

/**
 * Fetches the auth status from the sidecar and publishes it as auth state.
 * Call once from bootstrap.
 *
 * @returns {Promise<void>}
 */
async function restoreAgentSession(): Promise<void> {
  if (restored) {
    return
  }
  restored = true

  try {
    const response = await request('/auth/status')
    const status = (await response.json()) as AgentAuthStatus
    setAgentAuthState({
      status: status.accounts.length > 0 ? 'logged-in' : 'logged-out',
      accounts: status.accounts,
      reLogin: status.reLogin,
    })
  } catch {
    // Sidecar unreachable (e.g. not launched yet): stay 'unknown'; the
    // login flow surfaces its own error when the user acts.
  }
}

/**
 * Signs out of the provider: drops the sidecar's accounts (the credential
 * store rows) and clears local auth state.
 *
 * @returns {Promise<void>}
 */
async function signOutAgent(): Promise<void> {
  abortPendingLogin()
  await request('/auth/logout', { method: 'POST' }).catch(() => {})
  setAgentAuthState({ status: 'logged-out', accounts: [], reLogin: [] })
}

export { restoreAgentSession, signOutAgent }
