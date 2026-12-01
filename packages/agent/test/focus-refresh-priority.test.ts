import { describe, expect, it } from 'vite-plus/test'

import {
  ATTR,
  createChat,
  focusHarness,
  getFocus,
  refreshJson,
  seedSubmittedAttempt,
} from './focus-helpers'
import { runOfflineKeepAfterFailure, runStickingThenExplicit } from './focus-scenarios'

/**
 * Focus refresh self-report, priority order, and offline keep after provider failure.
 */

describe('Focus refresh self-report', () => {
  it('labels self-reported understanding and offers a fresh problem', async () => {
    const { app, server, learning } = await focusHarness()
    const chat = await createChat(server)
    const attemptId = seedSubmittedAttempt({
      learning,
      chatId: chat.id,
      problemId: '88888888-8888-4888-8888-888888888888',
      statement: 'Chain rule basics',
      response: "d/dx f(g(x)) = f'(g(x))g'(x)",
    })
    learning.commitTurn(chat.id, 'I understand the chain rule now', {
      ...ATTR,
      text: 'Glad that clicked.',
    })
    await refreshJson(app, chat.id, {
      claims: [{ text: 'I understand the chain rule now', attemptIds: [attemptId] }],
      nextStep: { kind: 'fresh-problem', text: 'Try a nested chain-rule derivative.' },
    })
    const got = await getFocus(app, chat.id)
    expect(got.focus?.claims[0]?.text).toMatch(/^Self-assessment:/iu)
    expect(got.focus?.nextStep).toMatchObject({ kind: 'fresh-problem' })
  })
})

describe('Focus refresh sticking then explicit', () => {
  it('applies explicit-request and sticking-point before resume', async () => {
    const { app, server, learning } = await focusHarness()
    const chat = await createChat(server)
    const result = await runStickingThenExplicit({ app, learning, chatId: chat.id })
    expect(result.stuck.focus?.nextStep).toMatchObject({ kind: 'sticking-point' })
    expect(result.asked.focus?.nextStep).toMatchObject({ kind: 'explicit-request' })
  })
})

describe('Focus refresh offline keep', () => {
  it('keeps stored recap offline after provider failure on refresh', async () => {
    const { app, server, learning } = await focusHarness()
    const chat = await createChat(server)
    const attemptId = seedSubmittedAttempt({
      learning,
      chatId: chat.id,
      problemId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      statement: 'Offline keep',
      response: 'ok',
    })
    const got = await runOfflineKeepAfterFailure({ app, chatId: chat.id, attemptId })
    expect(got.focus).toMatchObject({
      claims: [{ text: 'Completed offline keep.', attemptIds: [attemptId] }],
      nextStep: { kind: 'fresh-problem' },
      activity: { kind: 'attempt' },
    })
  })
})
