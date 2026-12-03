import { agentClient, readJson } from '../agent-client'
import { getAgentAuthState, setAgentAuthState } from './state'

interface RefreshAgentAuthOptions {
  strict?: boolean
}

async function refreshAgentAuth(options: RefreshAgentAuthOptions = {}): Promise<void> {
  try {
    const status = await readJson(agentClient.auth.status.$get())
    setAgentAuthState({
      ...getAgentAuthState(),
      status: status.accounts.length > 0 ? 'logged-in' : 'logged-out',
      accounts: status.accounts,
      reLogin: status.reLogin,
      selection: status.selection,
    })
  } catch (error) {
    if (getAgentAuthState().status === 'unknown') {
      setAgentAuthState({ ...getAgentAuthState(), status: 'error' })
    }
    if (options.strict === true) {
      throw error
    }
    return
  }
  await refreshAgentProviders()
  await refreshAgentModels()
}

async function refreshAgentProviders(): Promise<void> {
  try {
    const body = await readJson(agentClient.auth.providers.$get())
    setAgentAuthState({ ...getAgentAuthState(), providers: body.providers, providersError: false })
  } catch {
    setAgentAuthState({ ...getAgentAuthState(), providersError: true })
  }
}

async function refreshAgentModels(): Promise<void> {
  try {
    const body = await readJson(agentClient.auth.models.$get())
    setAgentAuthState({ ...getAgentAuthState(), models: body.providers })
  } catch {
    return
  }
}

export { refreshAgentAuth, refreshAgentModels, refreshAgentProviders }
