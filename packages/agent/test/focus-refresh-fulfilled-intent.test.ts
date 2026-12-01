import { describe, expect, it } from 'vite-plus/test'

import {
  ATTR,
  createChat,
  focusHarness,
  getFocus,
  refreshJson,
  seedProblem,
  seedSubmittedAttempt,
} from './focus-helpers'

/**
 * #90: fulfilled historical explicit/sticking intent must not permanently
 * outrank resume / fresh-problem. Current unfulfilled intent still wins.
 */

describe('Focus fulfilled explicit request yields resume', () => {
  it('does not keep explicit-request after a problem was already given', async () => {
    const { app, server, learning } = await focusHarness()
    const chat = await createChat(server)
    learning.commitTurn(chat.id, 'Please give me a problem', {
      ...ATTR,
      text: 'Here is a practice problem.',
    })
    const problemId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    seedProblem(learning, chat.id, { id: problemId, statement: 'Factor x^2-4' })
    learning.practiceAction(chat.id, problemId, { action: 'leave', draft: '(x-2)(x+2)?' })
    const drained = await refreshJson(app, chat.id, {
      claims: [],
      nextStep: { kind: 'resume', text: 'Finish factoring x^2-4.' },
    })
    expect(drained.error).toBeUndefined()
    const got = await getFocus(app, chat.id)
    expect(got.focus?.nextStep).toMatchObject({ kind: 'resume' })
  })
})

describe('Focus fulfilled sticking yields resume', () => {
  it('does not keep sticking-point after help was followed by a new unfinished problem', async () => {
    const { app, server, learning } = await focusHarness()
    const chat = await createChat(server)
    learning.commitTurn(chat.id, "I'm stuck on limits", {
      ...ATTR,
      text: 'Try approaching from both sides.',
    })
    const problemId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    seedProblem(learning, chat.id, { id: problemId, statement: 'Limit of (x-1)/(x-1)' })
    learning.practiceAction(chat.id, problemId, { action: 'leave', draft: '1?' })
    const drained = await refreshJson(app, chat.id, {
      claims: [],
      nextStep: { kind: 'resume', text: 'Finish the limit problem.' },
    })
    expect(drained.error).toBeUndefined()
    const got = await getFocus(app, chat.id)
    expect(got.focus?.nextStep).toMatchObject({ kind: 'resume' })
  })
})

describe('Focus fulfilled explicit yields fresh-problem', () => {
  it('offers fresh-problem after independent success despite an old practice request', async () => {
    const { app, server, learning } = await focusHarness()
    const chat = await createChat(server)
    learning.commitTurn(chat.id, 'give me a problem', {
      ...ATTR,
      text: 'Sure — try this.',
    })
    const attemptId = seedSubmittedAttempt({
      learning,
      chatId: chat.id,
      problemId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      statement: 'Compute 2+2',
      response: '4',
    })
    const drained = await refreshJson(app, chat.id, {
      claims: [{ text: 'Added two and two independently.', attemptIds: [attemptId] }],
      nextStep: { kind: 'fresh-problem', text: 'Try 3+5 next.' },
    })
    expect(drained.error).toBeUndefined()
    const got = await getFocus(app, chat.id)
    expect(got.focus?.nextStep).toMatchObject({ kind: 'fresh-problem' })
  })
})

describe('Focus current sticking still beats resume', () => {
  it('keeps sticking-point when the help request is still the latest learner intent', async () => {
    const { app, server, learning } = await focusHarness()
    const chat = await createChat(server)
    const problemId = 'ffffffff-ffff-4fff-8fff-ffffffffffff'
    seedProblem(learning, chat.id, { id: problemId, statement: 'Open chain rule' })
    learning.practiceAction(chat.id, problemId, { action: 'leave', draft: 'partial' })
    learning.commitTurn(chat.id, "I'm stuck on the inner derivative", {
      ...ATTR,
      text: 'Which factor is blocking you?',
    })
    const drained = await refreshJson(app, chat.id, {
      claims: [],
      nextStep: { kind: 'sticking-point', text: 'Untangle the inner derivative first.' },
    })
    expect(drained.error).toBeUndefined()
    const got = await getFocus(app, chat.id)
    expect(got.focus?.nextStep).toMatchObject({ kind: 'sticking-point' })
  })
})

describe('Focus superseded explicit yields current sticking', () => {
  it('drops old explicit-request after a later user turn when sticking is current', async () => {
    const { app, server, learning } = await focusHarness()
    const chat = await createChat(server)
    learning.commitTurn(chat.id, 'What should I do next?', {
      ...ATTR,
      text: 'You could revisit the last explanation.',
    })
    learning.commitTurn(chat.id, 'Can you walk through that explanation again?', {
      ...ATTR,
      text: 'Sure — here is the chain rule again in slower steps.',
    })
    learning.commitTurn(chat.id, "I'm stuck on the inner derivative", {
      ...ATTR,
      text: 'Which factor is blocking you?',
    })
    const drained = await refreshJson(app, chat.id, {
      claims: [],
      nextStep: {
        kind: 'sticking-point',
        text: 'Untangle the inner derivative before moving on.',
      },
    })
    expect(drained.error).toBeUndefined()
    const got = await getFocus(app, chat.id)
    expect(got.focus?.nextStep).toMatchObject({ kind: 'sticking-point' })
  })
})
