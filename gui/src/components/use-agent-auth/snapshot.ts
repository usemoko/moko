import { useEffect, useReducer } from 'react'

import { getAgentAuthState, subscribeAgentAuth } from '../../lib/agent-auth'
import type { AgentAuthState } from '../../lib/agent-auth'

function useAgentAuthSnapshot(): AgentAuthState {
  const [, bump] = useReducer((count: number) => count + 1, 0)
  useEffect(() => subscribeAgentAuth(bump), [])
  return getAgentAuthState()
}

export { useAgentAuthSnapshot }
