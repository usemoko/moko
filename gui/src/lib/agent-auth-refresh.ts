import { request } from './agent-auth-sidecar'
import { getAgentAuthState, setAgentAuthState } from './agent-auth-state'
import type { AgentAuthStatus, ProviderModels } from './agent-auth-state'

/**
 * Auth state refresh (spec #21, ticket #26): re-reads the sidecar's auth
 * status (accounts + re-login + the resolved active model selection) and
 * the picker catalog (/auth/models), publishing both to the auth state.
 * Used at bootstrap, after a login completes, and whenever the picker needs
 * to re-sync. Best-effort: a unreachable sidecar leaves the state unchanged.
 */

/**
 * Fetches /auth/status and /auth/models and publishes them as auth state.
 * Failures are swallowed (the caller's prior state stands); the login flow
 * surfaces its own errors when the user acts.
 *
 * @returns {Promise<void>}
 */
async function refreshAgentAuth(): Promise<void> {
  try {
    const response = await request('/auth/status')
    const status = (await response.json()) as AgentAuthStatus
    setAgentAuthState({
      status: status.accounts.length > 0 ? 'logged-in' : 'logged-out',
      accounts: status.accounts,
      reLogin: status.reLogin,
      selection: status.selection,
      models: getAgentAuthState().models,
    })
  } catch {
    return
  }
  await refreshAgentModels()
}

/**
 * Fetches the picker catalog (/auth/models) and patches it into the auth
 * state. Swallows failures like {@link refreshAgentAuth}.
 *
 * @returns {Promise<void>}
 */
async function refreshAgentModels(): Promise<void> {
  try {
    const response = await request('/auth/models')
    const body = (await response.json()) as { providers: ProviderModels[] }
    setAgentAuthState({ ...getAgentAuthState(), models: body.providers })
  } catch {
    // Sidecar unreachable: the previous catalog stands.
  }
}

export { refreshAgentAuth, refreshAgentModels }
