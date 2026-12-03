import { useSyncExternalStore } from 'react'

import { getAgentAuthState, subscribeAgentAuth } from '../../lib/agent-auth'
import type { AgentAuthState } from '../../lib/agent-auth'

function useAgentAuthSnapshot(): AgentAuthState {
  return useSyncExternalStore(subscribeAgentAuth, getAgentAuthState)
}

export { useAgentAuthSnapshot }
