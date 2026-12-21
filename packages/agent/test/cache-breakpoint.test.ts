import { describe, expect, it } from 'vite-plus/test'

import { moveTailBreakpoint, TURN_CONTEXT_HEADER } from '../src/routes/chat/cache-breakpoint'

const CACHE = { type: 'ephemeral' }
const tail = (cache = true) => ({
  type: 'text',
  text: `${TURN_CONTEXT_HEADER}\n\nstate`,
  ...(cache ? { cache_control: CACHE } : {}),
})

describe('moveTailBreakpoint', () => {
  it('moves the breakpoint from the tail to the learner block before it', () => {
    const params = {
      messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }, tail()] }],
    }
    expect(moveTailBreakpoint(params).messages[0]!.content).toEqual([
      { type: 'text', text: 'hi', cache_control: CACHE },
      tail(false),
    ])
    expect(params.messages[0]!.content[1]).toHaveProperty('cache_control')
  })

  it('leaves a tool-result continuation alone', () => {
    const params = {
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'hi' }, tail(false)] },
        { role: 'assistant', content: [] },
        { role: 'user', content: [{ type: 'tool_result', cache_control: CACHE }] },
      ],
    }
    expect(moveTailBreakpoint(params)).toBe(params)
  })

  it('leaves a last message without a tail alone', () => {
    const params = {
      messages: [{ role: 'user', content: [{ type: 'text', text: 'hi', cache_control: CACHE }] }],
    }
    expect(moveTailBreakpoint(params)).toBe(params)
  })
})
