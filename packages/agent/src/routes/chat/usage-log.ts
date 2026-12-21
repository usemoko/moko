import type { AgentMessage } from '@earendil-works/pi-agent-core'

import type { TurnContext } from './turn.js'

function logUsage(ctx: TurnContext, call: number, message: AgentMessage): void {
  if (message.role !== 'assistant') return
  const { input, output, cacheRead, cacheWrite } = message.usage
  const prompt = input + cacheRead + cacheWrite
  console.info(
    `moko usage ${JSON.stringify({
      chatId: ctx.chatId,
      provider: ctx.selection.provider,
      model: ctx.model.id,
      turn: ctx.history.filter((entry) => entry.role === 'user').length,
      call,
      input,
      cacheRead,
      cacheWrite,
      output,
      cachedShare: prompt === 0 ? 0 : Math.round((cacheRead / prompt) * 1000) / 1000,
    })}`,
  )
}

export { logUsage }
