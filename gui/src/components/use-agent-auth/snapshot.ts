import { useEffect, useReducer } from 'react'

import { getAgentAuthState, subscribeAgentAuth } from '../../lib/agent-auth'
import type { AgentAuthState } from '../../lib/agent-auth'

/**
 * React binding for the agent auth store: subscribes the calling component
 * to store changes and returns the current snapshot. The store lives
 * outside React, so reads during render are plain function calls; the
 * subscription supplies the re-render.
 */

/**
 * Subscribes to the agent auth store and returns its current snapshot.
 *
 * @returns {AgentAuthState} the current auth state.
 */
function useAgentAuthSnapshot(): AgentAuthState {
  const [, bump] = useReducer((count: number) => count + 1, 0)
  useEffect(() => subscribeAgentAuth(bump), [])
  return getAgentAuthState()
}

export { useAgentAuthSnapshot }
