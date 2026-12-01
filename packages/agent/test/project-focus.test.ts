import { describe, expect, it } from 'vite-plus/test'

import { createChat, mockAnthropicApi, sseResponse, assistantReply } from './chat/helpers'
import {
  drainRefresh,
  focusHarness,
  getFocus,
  JSON_NULL,
  seedSubmittedAttempt,
} from './focus-helpers'
import { expectSseOk, readSse } from './sse'

/**
 * Project Focus (#93): cross-chat claims, include flow, goal-change reassessment.
 */

async function getProjectFocus(
  app: { request: (url: string, init?: RequestInit) => Promise<Response> },
  projectId: string,
) {
  const response = await app.request(`http://127.0.0.1/projects/${projectId}/focus`)
  const json: unknown = await response.json()
  return { status: response.status, body: json as Record<string, unknown> }
}

async function refreshProjectJson(
  app: { request: (url: string, init?: RequestInit) => Promise<Response> },
  projectId: string,
  payload: unknown,
) {
  mockAnthropicApi({
    messages: () => sseResponse(assistantReply(JSON.stringify(payload))),
  })
  const response = await app.request(`http://127.0.0.1/projects/${projectId}/focus/refresh`, {
    method: 'POST',
  })
  expectSseOk(response)
  if (response.body === null) {
    throw new Error('missing body')
  }
  return drainRefresh(readSse(response.body))
}

describe('Project Focus offline', () => {
  it('returns project-scoped recap with goal and empty claims', async () => {
    const { app, learning } = await focusHarness()
    const project = learning.createProject({
      title: 'Replicas',
      goal: 'Diagnose stale reads',
      path: ['quorum'],
      nextStep: 'Try a two-replica sketch',
    })
    learning.createChat(project.id)
    const got = await getProjectFocus(app, project.id)
    expect(got.status).toBe(200)
    const focus = (got.body as { focus: Record<string, unknown> }).focus
    expect(focus).toMatchObject({
      projectId: project.id,
      goal: 'Diagnose stale reads',
      claims: [],
      nextStep: JSON_NULL,
      generatedAt: JSON_NULL,
    })
    expect(focus.activity).toMatchObject({ kind: 'empty' })
  })

  it('rejects unknown project ids', async () => {
    const { app } = await focusHarness()
    const got = await getProjectFocus(app, '00000000-0000-4000-8000-000000000000')
    expect(got.status).toBe(404)
  })
})

describe('Project Focus include flow', () => {
  it('moves a Standalone chat with attempts when includeChatId is set', async () => {
    const { app, server, learning } = await focusHarness()
    const standalone = await createChat(server)
    const attemptId = seedSubmittedAttempt({
      learning,
      chatId: standalone.id,
      problemId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      statement: 'Explain quorum reads',
      response: 'Majority of replicas',
    })
    // Standalone Focus still works before include.
    expect((await getFocus(app, standalone.id)).status).toBe(200)

    const created = await server.request('http://127.0.0.1/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Stale reads',
        goal: 'Diagnose stale reads',
        path: ['quorum'],
        nextStep: null,
        includeChatId: standalone.id,
      }),
    })
    expect(created.status).toBe(201)
    const project = (await created.json()) as { id: string }
    const detail = learning.readChat(standalone.id)
    expect(detail?.chat.projectId).toBe(project.id)
    // Chat Focus rejects once included; Project Focus sees the attempt.
    expect((await getFocus(app, standalone.id)).status).toBe(409)
    await refreshProjectJson(app, project.id, {
      claims: [
        {
          text: 'Explained quorum reads independently.',
          attemptIds: [attemptId],
          work: 'independent',
          role: 'progress',
        },
      ],
      nextStep: { kind: 'fresh-problem', text: 'Try a two-replica write.' },
    })
    const got = await getProjectFocus(app, project.id)
    expect(got.status).toBe(200)
    const focus = (got.body as { focus: { claims: unknown[] } }).focus
    expect(focus.claims).toEqual([
      {
        text: 'Explained quorum reads independently.',
        attemptIds: [attemptId],
        work: 'independent',
        role: 'progress',
      },
    ])
    // Included chat material is not a Project source.
    expect(learning.sources.list(project.id)).toEqual([])
  })

  it('creates without moving the chat when includeChatId is omitted', async () => {
    const { server, learning } = await focusHarness()
    const standalone = await createChat(server)
    const created = await server.request('http://127.0.0.1/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Other',
        goal: 'Learn B-trees',
        path: [],
        nextStep: null,
      }),
    })
    expect(created.status).toBe(201)
    expect(learning.readChat(standalone.id)?.chat.projectId).toBeUndefined()
  })
})

describe('Project Focus cross-chat claims', () => {
  it('accepts claims that cite attempts from multiple project chats', async () => {
    const { app, learning } = await focusHarness()
    const project = learning.createProject({
      title: 'Calc',
      goal: 'Derivatives',
      path: ['limits'],
      nextStep: null,
    })
    const chatA = learning.createChat(project.id)
    const chatB = learning.createChat(project.id)
    const attemptA = seedSubmittedAttempt({
      learning,
      chatId: chatA.id,
      problemId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      statement: 'd/dx x^2',
      response: '2x',
    })
    const attemptB = seedSubmittedAttempt({
      learning,
      chatId: chatB.id,
      problemId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      statement: 'd/dx sin x',
      response: 'cos x',
    })
    // Mark second attempt assisted via direct store if needed — submit is independent.
    // Seed an assisted claim only on independent for A; B independent too.
    await refreshProjectJson(app, project.id, {
      claims: [
        {
          text: 'Differentiated x^2 independently.',
          attemptIds: [attemptA],
          work: 'independent',
          role: 'progress',
        },
        {
          text: 'Differentiated sin x independently in a later chat.',
          attemptIds: [attemptB],
          work: 'independent',
          role: 'progress',
        },
        {
          text: 'Conflicting fluency on chain rule.',
          attemptIds: [attemptA, attemptB],
          work: 'independent',
          role: 'uncertainty',
        },
        {
          text: 'Dropped — wrong work label',
          attemptIds: [attemptA],
          work: 'assisted',
          role: 'progress',
        },
        {
          text: 'Dropped — missing role',
          attemptIds: [attemptA],
          work: 'independent',
        },
      ],
      nextStep: { kind: 'fresh-problem', text: 'Try d/dx of cos x.' },
    })
    const got = await getProjectFocus(app, project.id)
    const claims = (got.body as { focus: { claims: { text: string; role: string }[] } }).focus
      .claims
    expect(claims.map((c) => c.text)).toEqual([
      'Differentiated x^2 independently.',
      'Differentiated sin x independently in a later chat.',
      'Conflicting fluency on chain rule.',
    ])
    expect(claims[2]?.role).toBe('uncertainty')
    expect(
      (got.body as { focus: { claims: { uncertain?: boolean }[] } }).focus.claims[2]?.uncertain,
    ).toBe(true)
  })
})

describe('Project Focus goal change reassessment', () => {
  it('clears stored claims after goal change until refresh reassesses as groundwork', async () => {
    const { app, learning } = await focusHarness()
    const project = learning.createProject({
      title: 'Systems',
      goal: 'Explain quorum',
      path: [],
      nextStep: null,
    })
    const chat = learning.createChat(project.id)
    const attemptId = seedSubmittedAttempt({
      learning,
      chatId: chat.id,
      problemId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      statement: 'What is quorum?',
      response: 'Majority',
    })
    await refreshProjectJson(app, project.id, {
      claims: [
        {
          text: 'Defined quorum independently.',
          attemptIds: [attemptId],
          work: 'independent',
          role: 'progress',
        },
      ],
      nextStep: { kind: 'fresh-problem', text: 'Apply quorum to writes.' },
    })
    expect(
      ((await getProjectFocus(app, project.id)).body as { focus: { claims: unknown[] } }).focus
        .claims,
    ).toHaveLength(1)

    const updated = learning.updateProject(project.id, {
      title: 'Systems',
      goal: 'Diagnose stale reads under quorum',
      path: ['quorum'],
      nextStep: 'Compare replica versions',
    })
    expect(updated?.goal).toBe('Diagnose stale reads under quorum')

    const afterGoal = await getProjectFocus(app, project.id)
    const focusAfter = (afterGoal.body as { focus: Record<string, unknown> }).focus
    expect(focusAfter.goal).toBe('Diagnose stale reads under quorum')
    expect(focusAfter.claims).toEqual([])
    expect(focusAfter.generatedAt).toBe(JSON_NULL)

    await refreshProjectJson(app, project.id, {
      claims: [
        {
          text: 'Earlier quorum definition is groundwork for stale-read diagnosis.',
          attemptIds: [attemptId],
          work: 'independent',
          role: 'groundwork',
        },
      ],
      nextStep: { kind: 'fresh-problem', text: 'Sketch a stale read.' },
    })
    const reassessed = await getProjectFocus(app, project.id)
    expect(
      (reassessed.body as { focus: { claims: { role: string; text: string }[] } }).focus.claims,
    ).toEqual([
      {
        text: 'Earlier quorum definition is groundwork for stale-read diagnosis.',
        attemptIds: [attemptId],
        work: 'independent',
        role: 'groundwork',
      },
    ])
  })
})

describe('Project Focus refresh goal race', () => {
  it('rejects model output when the goal changes during refresh', async () => {
    const { app, learning } = await focusHarness()
    const project = learning.createProject({
      title: 'Systems',
      goal: 'Explain quorum',
      path: [],
      nextStep: null,
    })
    const chat = learning.createChat(project.id)
    const attemptId = seedSubmittedAttempt({
      learning,
      chatId: chat.id,
      problemId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      statement: 'What is quorum?',
      response: 'Majority',
    })

    mockAnthropicApi({
      messages: () => {
        // Goal change while the model turn is in flight (clear + new goal).
        learning.updateProject(project.id, {
          title: 'Systems',
          goal: 'Diagnose stale reads under quorum',
          path: ['quorum'],
          nextStep: 'Compare replica versions',
        })
        return sseResponse(
          assistantReply(
            JSON.stringify({
              claims: [
                {
                  text: 'Defined quorum independently for the prior goal.',
                  attemptIds: [attemptId],
                  work: 'independent',
                  role: 'progress',
                },
              ],
              nextStep: { kind: 'fresh-problem', text: 'Apply quorum to writes.' },
            }),
          ),
        )
      },
    })

    const response = await app.request(`http://127.0.0.1/projects/${project.id}/focus/refresh`, {
      method: 'POST',
    })
    expectSseOk(response)
    if (response.body === null) {
      throw new Error('missing body')
    }
    const drain = await drainRefresh(readSse(response.body))
    expect(drain.error).toMatch(/goal changed/i)

    const got = await getProjectFocus(app, project.id)
    expect(got.status).toBe(200)
    const focus = (got.body as { focus: Record<string, unknown> }).focus
    expect(focus.goal).toBe('Diagnose stale reads under quorum')
    expect(focus.claims).toEqual([])
    expect(focus.generatedAt).toBe(JSON_NULL)
  })
})
