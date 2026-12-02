import { agentClient, readJson } from '../agent-client'
import { getAgentAuthState, setAgentAuthState } from './state'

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

async function refreshAgentProviders(): Promise<void> {
  try {
    const body = await readJson(agentClient.auth.providers.$get())
    setAgentAuthState({ ...getAgentAuthState(), providers: body.providers })
  } catch {}
}

async function refreshAgentModels(): Promise<void> {
  try {
    const body = await readJson(agentClient.auth.models.$get())
    setAgentAuthState({ ...getAgentAuthState(), models: body.providers })
  } catch {}
}

export { refreshAgentAuth, refreshAgentModels, refreshAgentProviders }
