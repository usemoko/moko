import { describe, expect, it } from 'vite-plus/test'

import { ATTR, createChat, focusHarness, getFocus, JSON_NULL, seedProblem } from './focus-helpers'

/**
 * Seam tests for Standalone Focus (#90): offline GET activity kinds and
 * Project/unknown rejection via createFocusHandlers + app.request.
 */

describe('Focus offline empty explanation', () => {
  it('GET works offline with local activity and empty stored claims', async () => {
    const { app, server, learning } = await focusHarness()
    const chat = await createChat(server)
    learning.commitTurn(chat.id, 'Explain derivatives', {
      ...ATTR,
      text: 'A derivative measures instantaneous rate of change.',
    })
    const got = await getFocus(app, chat.id)
    expect(got.status).toBe(200)
    expect(got.focus).toMatchObject({
      chatId: chat.id,
      claims: [],
      nextStep: JSON_NULL,
      generatedAt: JSON_NULL,
      activity: { kind: 'explanation' },
    })
    expect(got.focus?.activity.text).toMatch(/derivative/iu)
  })
})

describe('Focus offline unfinished activity', () => {
  it('reports unfinished-problem for an open problem', async () => {
    const { app, server, learning } = await focusHarness()
    const chat = await createChat(server)
    seedProblem(learning, chat.id, {
      id: '11111111-1111-4111-8111-111111111111',
      statement: 'Integrate x^2',
    })
    const got = await getFocus(app, chat.id)
    expect(got.focus?.activity.kind).toBe('unfinished-problem')
  })
})

describe('Focus offline skip activity', () => {
  it('reports skip after practice skip', async () => {
    const { app, server, learning } = await focusHarness()
    const chat = await createChat(server)
    const problemId = '11111111-1111-4111-8111-111111111111'
    seedProblem(learning, chat.id, { id: problemId, statement: 'Integrate x^2' })
    expect(learning.practiceAction(chat.id, problemId, { action: 'skip' })?.status).toBe('skipped')
    const got = await getFocus(app, chat.id)
    expect(got.focus?.activity.kind).toBe('skip')
  })
})

describe('Focus offline reveal activity', () => {
  it('reports reveal after solution reveal', async () => {
    const { app, server, learning } = await focusHarness()
    const chat = await createChat(server)
    const revealId = '22222222-2222-4222-8222-222222222222'
    seedProblem(learning, chat.id, { id: revealId, statement: 'Differentiate sin x' })
    expect(learning.practiceAction(chat.id, revealId, { action: 'reveal' })?.status).toBe(
      'revealed',
    )
    const got = await getFocus(app, chat.id)
    expect(got.focus?.activity.kind).toBe('reveal')
  })
})

describe('Focus offline attempt activity', () => {
  it('reports attempt after submit', async () => {
    const { app, server, learning } = await focusHarness()
    const chat = await createChat(server)
    const attemptProblem = '33333333-3333-4333-8333-333333333333'
    seedProblem(learning, chat.id, { id: attemptProblem, statement: 'Solve 2x=4' })
    const submitted = learning.practiceAction(chat.id, attemptProblem, {
      action: 'submit',
      response: 'x=2',
    })
    expect(submitted?.status).toBe('submitted')
    const got = await getFocus(app, chat.id)
    expect(got.focus?.activity.kind).toBe('attempt')
  })
})

describe('Focus offline project rejection', () => {
  it('rejects Project chats and unknown ids', async () => {
    const { app, learning } = await focusHarness()
    const project = learning.createProject({
      title: 'Calc',
      goal: 'Learn calculus',
      path: ['limits'],
      nextStep: 'Start with limits',
    })
    const projectChat = learning.createChat(project.id)
    const projectGot = await getFocus(app, projectChat.id)
    expect(projectGot.status).toBe(409)
    const missing = await getFocus(app, '00000000-0000-4000-8000-000000000000')
    expect(missing.status).toBe(404)
  })
})
