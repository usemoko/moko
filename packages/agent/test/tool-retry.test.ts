import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { mockAnthropicApi, sseResponse } from './chat/helpers'
import type { MessagesRequest } from './chat/helpers'
import { oneTool, postTurn, teachingHarness } from './teaching/helpers'

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

const unsafe = () =>
  sseResponse(
    oneTool('ask_prediction_check', {
      language: 'javascript',
      code: "require('fs').writeFileSync('/tmp/x', 'x')",
    }),
  )
const safe = () =>
  sseResponse(
    oneTool('ask_prediction_check', {
      language: 'javascript',
      code: "console.log([10, 9, 1].sort().join(','))",
    }),
  )

async function turnWith(replies: (() => Response)[]) {
  const h = await teachingHarness()
  cleanups.push(h.cleanup)
  const requests: MessagesRequest[] = []
  mockAnthropicApi({
    messages: (request, index) => {
      requests.push(request)
      const reply = replies[index]
      if (reply === undefined) throw new Error('unexpected provider call')
      return reply()
    },
  })
  const chatId = h.learning.createChat().id
  const events = await postTurn(h.app, { chatId, text: 'Teach me sort' })
  return { events, requests, check: h.learning.predictions.latest(chatId) }
}

describe('refused structured tool calls', () => {
  it('lets the model retry once with the refusal in context', async () => {
    const { events, requests, check } = await turnWith([unsafe, safe])
    expect(events).toContain('done')
    expect(requests).toHaveLength(2)
    expect(JSON.stringify(requests[1])).toContain('must not use files')
    expect(check?.code).toContain('sort')
  })

  it('ends the turn with an error after a second refusal', async () => {
    const { events, requests, check } = await turnWith([unsafe, unsafe])
    expect(events).toContain('error')
    expect(requests).toHaveLength(2)
    expect(check).toBeUndefined()
  })
})
