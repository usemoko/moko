import { agentClient, readJson } from '../agent-client'
import { getAgentAuthState, setAgentAuthState } from './state'
import type { AgentAuthState } from './state'

interface RefreshAgentAuthOptions {
  strict?: boolean
}

type AuthPatch = Partial<AgentAuthState>

async function refreshAgentAuth(options: RefreshAgentAuthOptions = {}): Promise<void> {
  const catalog = Promise.all([loadProviders(), loadModels()])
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
  const [providers, models] = await catalog
  setAgentAuthState({ ...getAgentAuthState(), ...providers, ...models })
}

async function loadProviders(): Promise<AuthPatch> {
  try {
    const body = await readJson(agentClient.auth.providers.$get())
    return { providers: body.providers, providersError: false }
  } catch {
    return { providersError: true }
  }
}

async function loadModels(): Promise<AuthPatch> {
  try {
    const body = await readJson(agentClient.auth.models.$get())
    return { models: body.providers }
  } catch {
    return {}
  }
}

async function refreshAgentProviders(): Promise<void> {
  const patch = await loadProviders()
  setAgentAuthState({ ...getAgentAuthState(), ...patch })
}

async function refreshAgentModels(): Promise<void> {
  const patch = await loadModels()
  if (patch.models !== undefined) setAgentAuthState({ ...getAgentAuthState(), ...patch })
}

export { refreshAgentAuth, refreshAgentModels, refreshAgentProviders }
