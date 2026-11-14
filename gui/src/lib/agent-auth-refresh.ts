import { getAgentAuthState, setAgentAuthState } from './agent-auth-state'
import { agentClient, readJson } from './agent-client'

/**
 * Auth state refresh (spec #21, tickets #25/#26/#29; typed against the
 * shared contract in #31): re-reads the sidecar's auth status (accounts +
 * re-login + the resolved active model selection), the addable providers
 * (/auth/providers), and the picker catalog (/auth/models) through the
 * typed `hc` client, publishing all to the auth state. Used at bootstrap,
 * after a login completes, and whenever the picker needs to re-sync.
 * Best-effort: an unreachable sidecar leaves the state unchanged.
 */

/**
 * Fetches /auth/status, /auth/providers, and /auth/models and publishes
 * them as auth state. Failures are swallowed (the caller's prior state
 * stands); the login flow surfaces its own errors when the user acts.
 *
 * @returns {Promise<void>}
 */
async function refreshAgentAuth(): Promise<void> {
  try {
    const status = await readJson(agentClient.auth.status.$get())
    setAgentAuthState({
      status: status.accounts.length > 0 ? 'logged-in' : 'logged-out',
      accounts: status.accounts,
      reLogin: status.reLogin,
      selection: status.selection,
      models: getAgentAuthState().models,
      providers: getAgentAuthState().providers,
    })
  } catch {
    return
  }
  await refreshAgentProviders()
  await refreshAgentModels()
}

/**
 * Fetches the addable providers (/auth/providers) and patches them into the
 * auth state. Swallows failures like {@link refreshAgentAuth}.
 *
 * @returns {Promise<void>}
 */
async function refreshAgentProviders(): Promise<void> {
  try {
    const body = await readJson(agentClient.auth.providers.$get())
    setAgentAuthState({ ...getAgentAuthState(), providers: body.providers })
  } catch {
    // Sidecar unreachable: the previous provider list stands.
  }
}

/**
 * Fetches the picker catalog (/auth/models) and patches it into the auth
 * state. Swallows failures like {@link refreshAgentAuth}.
 *
 * @returns {Promise<void>}
 */
async function refreshAgentModels(): Promise<void> {
  try {
    const body = await readJson(agentClient.auth.models.$get())
    setAgentAuthState({ ...getAgentAuthState(), models: body.providers })
  } catch {
    // Sidecar unreachable: the previous catalog stands.
  }
}

export { refreshAgentAuth, refreshAgentModels, refreshAgentProviders }
