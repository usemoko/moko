import { agentClient, readJson } from '../agent-client'
import { getAgentAuthState, getAgentConnectionError, setAgentAuthState } from './state'

interface RefreshAgentAuthOptions {
  strict?: boolean
}

async function refreshAgentAuth(options: RefreshAgentAuthOptions = {}): Promise<void> {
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
  } catch (error) {
    const discovery = getAgentConnectionError()
    if (discovery !== undefined) {
      setAgentAuthState({
        ...getAgentAuthState(),
        status: 'error',
        error: `could not discover the local agent connection: ${discovery}`,
      })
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
