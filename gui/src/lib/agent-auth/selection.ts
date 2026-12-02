import { agentClient, ensureOk } from '../agent-client'
import { getAgentAuthState, setAgentAuthState } from './state'
import type { ActiveModelSelection } from './state'

async function setActiveSelection(selection: ActiveModelSelection): Promise<void> {
  await ensureOk(agentClient.auth.selection.$post({ json: selection }))
  setAgentAuthState({ ...getAgentAuthState(), selection })
}

export { setActiveSelection }
