import { describe, expect, it } from 'vite-plus/test'

import { createChat, focusHarness, getFocus, JSON_NULL, refreshJson } from './focus-helpers'
import { runSkipThenForcedFresh } from './focus-scenarios'

/**
 * Focus refresh skip / empty-scope next-step rules.
 */

describe('Focus refresh practice skip', () => {
  it('respects practice skip and rejects unprompted fresh-problem', async () => {
    const { app, server, learning } = await focusHarness()
    const chat = await createChat(server)
    const result = await runSkipThenForcedFresh({
      app,
      learning,
      chatId: chat.id,
      problemId: '77777777-7777-4777-8777-777777777777',
    })
    expect(result.forced.error ?? '').toMatch(/next step|Focus/iu)
    expect(result.afterForced.focus?.nextStep).toMatchObject({ kind: 'continue' })
  })
})

describe('Focus refresh empty chat', () => {
  it('keeps null next step; time alone never forces a revisit', async () => {
    const { app, server } = await focusHarness()
    const chat = await createChat(server)
    const got = await getFocus(app, chat.id)
    expect(got.focus).toMatchObject({
      activity: { kind: 'empty' },
      claims: [],
      nextStep: JSON_NULL,
      generatedAt: JSON_NULL,
    })
    const drained = await refreshJson(app, chat.id, {
      claims: [],
      nextStep: { kind: 'fresh-problem', text: 'Start practicing.' },
    })
    expect(drained.error ?? '').toMatch(/next step|Focus/iu)
    const after = await getFocus(app, chat.id)
    expect(after.focus).toMatchObject({ nextStep: JSON_NULL, generatedAt: JSON_NULL })
  })
})
