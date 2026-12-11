import type { AgentToolResult } from '@earendil-works/pi-agent-core'

const MAX_TOOL_RETRIES = 1

function toolResult(text: string, isError = false): AgentToolResult {
  return {
    content: [{ type: 'text', text }],
    details: {},
    ...(isError ? { isError: true } : {}),
  }
}

interface Refusals {
  exhausted: () => AgentToolResult | undefined
  refuse: (reason: string) => AgentToolResult
}

function createRefusals(giveUp: string): Refusals {
  let refused = 0
  const spent = (): boolean => refused > MAX_TOOL_RETRIES
  return {
    exhausted: () => (spent() ? toolResult(`No more retries. ${giveUp}`, true) : undefined),
    refuse: (reason) => {
      refused += 1
      return toolResult(spent() ? `${reason} No more retries. ${giveUp}` : reason, true)
    },
  }
}

export { createRefusals, MAX_TOOL_RETRIES, toolResult }
export type { Refusals }
