import { abortPendingLogin } from './agent-auth-login'
import { refreshAgentAuth } from './agent-auth-refresh'
import { setAgentAuthState } from './agent-auth-state'
import { agentClient, ensureOk } from './agent-client'

/**
 * App-start wiring for provider auth (spec #21, tickets #25/#26; typed
 * against the shared contract in #31): the sidecar owns the credential
 * store, so bootstrap is a single status fetch through the typed `hc`
 * client — no keychain reads, no credential injection, no rotation mirror.
 * Idempotent and best-effort: the app must start cleanly when the sidecar
 * is not up yet (the login flow retries implicitly).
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
  // The validated route input makes `json` required, so the no-argument
  // shape can't be expressed client-side; `null` is the contract's explicit
  // "absent body" value and hits the same sign-out-all default (the wire
  // body is the JSON literal `null`, which the boundary pre-seeds for
  // bodyless requests too).
  await ensureOk(
    agentClient.auth.logout.$post({ json: provider === undefined ? null : { provider } }),
  ).catch(() => {})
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
 * secret is never returned to the gui — accounts are referenced by their
 * public key.
 *
 * @param {string} provider - the account's provider id.
 * @param {string} account - the account's public key.
 * @returns {Promise<void>}
 */
async function removeAgentAccount(provider: string, account: string): Promise<void> {
  await ensureOk(agentClient.auth.accounts.delete.$post({ json: { provider, account } }))
  await refreshAgentAuth()
}

export { removeAgentAccount, restoreAgentSession, signOutAgent }
