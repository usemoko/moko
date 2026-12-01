import { describe, expect, it } from 'vite-plus/test'

import {
  createChat,
  focusHarness,
  getFocus,
  refreshJson,
  seedProblem,
  seedSubmittedAttempt,
} from './focus-helpers'
import { runValidThenInvalidRefresh } from './focus-scenarios'

/**
 * Focus refresh claim filtering and invalid output keep.
 */

describe('Focus refresh valid then invalid keep', () => {
  it('keeps prior store when refresh output is invalid', async () => {
    const { app, server, learning } = await focusHarness()
    const chat = await createChat(server)
    const attemptId = seedSubmittedAttempt({
      learning,
      chatId: chat.id,
      problemId: '44444444-4444-4444-8444-444444444444',
      statement: 'Compute 3+4',
      response: '7',
    })
    const result = await runValidThenInvalidRefresh({ app, chatId: chat.id, attemptId })
    expect(result.afterValid.focus?.claims).toEqual([
      { text: 'Solved 3+4 independently.', attemptIds: [attemptId] },
    ])
    expect(result.afterBad.focus?.claims).toEqual([
      { text: 'Solved 3+4 independently.', attemptIds: [attemptId] },
    ])
    expect(result.afterBad.focus?.generatedAt).toBe(result.priorGeneratedAt)
  })
})

describe('Focus refresh forbidden claim filter', () => {
  it('filters mastery, review-due, misconception, and uncited claims', async () => {
    const { app, server, learning } = await focusHarness()
    const chat = await createChat(server)
    const attemptId = seedSubmittedAttempt({
      learning,
      chatId: chat.id,
      problemId: '55555555-5555-4555-8555-555555555555',
      statement: 'Compute 5+5',
      response: '10',
    })
    await refreshJson(app, chat.id, {
      claims: [
        { text: 'Mastery level high on sums.', attemptIds: [attemptId] },
        { text: 'Review-due tomorrow for arithmetic.', attemptIds: [attemptId] },
        { text: 'Persistent misconception about carrying.', attemptIds: [attemptId] },
        {
          text: 'Uncited claim must drop.',
          attemptIds: ['99999999-9999-4999-8999-999999999999'],
        },
        { text: 'Added five and five without help.', attemptIds: [attemptId] },
      ],
      nextStep: { kind: 'fresh-problem', text: 'Try 6+7 next.' },
    })
    const got = await getFocus(app, chat.id)
    expect(got.focus?.claims).toEqual([
      { text: 'Added five and five without help.', attemptIds: [attemptId] },
    ])
  })
})

describe('Focus refresh resume next step', () => {
  it('requires resume next-step for unfinished unskipped hidden problems', async () => {
    const { app, server, learning } = await focusHarness()
    const chat = await createChat(server)
    const problemId = '66666666-6666-4666-8666-666666666666'
    seedProblem(learning, chat.id, { id: problemId, statement: 'Factor x^2-1' })
    learning.practiceAction(chat.id, problemId, { action: 'leave', draft: '(x-1)(x+1)?' })
    await refreshJson(app, chat.id, {
      claims: [],
      nextStep: { kind: 'resume', text: 'Finish factoring x^2-1.' },
    })
    const got = await getFocus(app, chat.id)
    expect(got.focus).toMatchObject({
      activity: { kind: 'unfinished-problem' },
      nextStep: { kind: 'resume', text: 'Finish factoring x^2-1.' },
    })
  })
})
