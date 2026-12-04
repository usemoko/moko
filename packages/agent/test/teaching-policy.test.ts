import { randomUUID } from 'node:crypto'

import type { LearningStore } from '@moko/learning'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import { assistantReply, createChat, mockAnthropicApi, sseResponse } from './chat/helpers'
import { chatMessages, postTurn, teachingHarness, teachingPrompt } from './teaching/helpers'
import {
  effectiveLevels,
  getPolicy,
  removeOverride,
  setOverride,
  textThenTools,
  turnFrames,
  undoNote,
} from './teaching/policy'

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

async function harness() {
  const h = await teachingHarness()
  cleanups.push(h.cleanup)
  return h
}

describe('teaching policy view (#136)', () => {
  it('starts a new Standalone chat on the default dials with no change log', async () => {
    const { app } = await harness()
    const chat = await createChat(app)

    const { status, body } = await getPolicy(app, `/chats/${chat.id}`)

    expect(status).toBe(200)
    expect(body).toMatchObject({
      scope: { kind: 'chat', id: chat.id },
      schemaVersion: 'policy-v1',
      tags: [],
      changes: [],
    })
    expect(
      body.dials.map(({ dial, level, source, locked }) => ({ dial, level, source, locked })),
    ).toEqual([
      { dial: 'guidance', level: 'independent_problem', source: 'default', locked: false },
      { dial: 'sequence', level: 'explain_first', source: 'default', locked: false },
      { dial: 'hint_start', level: 'method', source: 'default', locked: false },
      { dial: 'questioning', level: 'low', source: 'default', locked: false },
      { dial: 'depth', level: 'brief', source: 'default', locked: false },
    ])
    expect(body.dials.find(({ dial }) => dial === 'questioning')?.learnerOnlyLevels).toEqual([
      'none',
    ])
  })

  it('records the policy snapshot a turn ran under in its message trace', async () => {
    mockAnthropicApi({ messages: () => sseResponse(assistantReply('Short answer.')) })
    const { app } = await harness()
    const chat = await createChat(app)

    await postTurn(app, { chatId: chat.id, text: 'Explain heaps' })

    const { body } = await getPolicy(app, `/chats/${chat.id}`)
    const messages = await chatMessages(app, chat.id)
    expect(messages[1]).toMatchObject({ trace: { policySnapshotId: body.snapshotId } })
  })

  it('returns 404 for an unknown scope', async () => {
    const { app } = await harness()
    const missing = '00000000-0000-4000-8000-000000000000'
    expect((await getPolicy(app, `/chats/${missing}`)).status).toBe(404)
    expect((await getPolicy(app, `/projects/${missing}`)).status).toBe(404)
  })
})

async function createProject(app: AgentApp): Promise<{ projectId: string; chatIds: string[] }> {
  const created = await app.request('http://127.0.0.1/projects', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      title: 'Raft',
      goal: 'Understand Raft well enough to implement it',
      path: ['Leader election', 'Log replication'],
      nextStep: 'Read the paper',
    }),
  })
  const project = (await created.json()) as { id: string }
  const chatIds: string[] = []
  for (let i = 0; i < 2; i += 1) {
    const chat = await app.request(`http://127.0.0.1/projects/${project.id}/chats`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })
    chatIds.push(((await chat.json()) as { id: string }).id)
  }
  return { projectId: project.id, chatIds }
}

const QUIZ_FIRST = 'Ask one focused check question before explaining and one after the explanation.'

describe('Learner overrides via routes (#136)', () => {
  it('sets a scope override that wins, locks the dial and reaches the next prompt', async () => {
    const api = mockAnthropicApi({ messages: () => sseResponse(assistantReply('Sure.')) })
    const { app } = await harness()
    const chat = await createChat(app)

    const set = await setOverride(app, `/chats/${chat.id}`, {
      dial: 'questioning',
      level: 'medium',
    })

    expect(set.status).toBe(200)
    expect(set.body.dials.find(({ dial }) => dial === 'questioning')).toMatchObject({
      level: 'medium',
      source: 'learner',
      locked: true,
      override: 'medium',
    })
    await postTurn(app, { chatId: chat.id, text: 'Explain tries' })
    expect(teachingPrompt(api.messages[0]!)).toContain(QUIZ_FIRST)
    const messages = await chatMessages(app, chat.id)
    expect(messages[1]).toMatchObject({ trace: { policySnapshotId: set.body.snapshotId } })
  })

  it('removes an override, restoring the level beneath and logging both changes', async () => {
    const { app } = await harness()
    const chat = await createChat(app)
    const scope = `/chats/${chat.id}`
    const set = await setOverride(app, scope, { dial: 'depth', level: 'stepwise' })

    const removed = await removeOverride(app, scope, 'depth')

    expect(removed.status).toBe(200)
    expect(effectiveLevels(removed.body).depth).toBe('brief')
    expect(removed.body.dials.find(({ dial }) => dial === 'depth')).toMatchObject({
      source: 'default',
      locked: false,
      override: null,
    })
    expect(removed.body.changes).toEqual([
      expect.objectContaining({
        trigger: 'override',
        dial: 'depth',
        tag: null,
        source: 'learner',
        from: 'stepwise',
        to: null,
      }),
      expect.objectContaining({
        snapshotId: set.body.snapshotId,
        trigger: 'override',
        dial: 'depth',
        source: 'learner',
        from: null,
        to: 'stepwise',
      }),
    ])
  })

  it('lets the learner choose a learner-only level', async () => {
    const api = mockAnthropicApi({ messages: () => sseResponse(assistantReply('Sure.')) })
    const { app } = await harness()
    const chat = await createChat(app)

    const set = await setOverride(app, `/chats/${chat.id}`, { dial: 'questioning', level: 'none' })

    expect(set.status).toBe(200)
    expect(effectiveLevels(set.body).questioning).toBe('none')
    await postTurn(app, { chatId: chat.id, text: 'Explain tries' })
    expect(teachingPrompt(api.messages[0]!)).toContain('Do not ask check questions')
  })

  it('rejects unknown dials and levels and keeps the previous snapshot', async () => {
    const { app } = await harness()
    const chat = await createChat(app)
    const scope = `/chats/${chat.id}`
    const before = await getPolicy(app, scope)

    expect((await setOverride(app, scope, { dial: 'questioning', level: 'loud' })).status).toBe(400)
    expect((await setOverride(app, scope, { dial: 'tone', level: 'warm' })).status).toBe(400)
    expect(
      (await setOverride(app, scope, { dial: 'depth', level: 'brief', tag: 'raft' })).status,
    ).toBe(400)
    expect((await getPolicy(app, scope)).body.snapshotId).toBe(before.body.snapshotId)
  })

  it('shares one Project policy across its chats and both route families', async () => {
    const api = mockAnthropicApi({ messages: () => sseResponse(assistantReply('Sure.')) })
    const { app } = await harness()
    const { projectId, chatIds } = await createProject(app)

    await setOverride(app, `/projects/${projectId}`, { dial: 'questioning', level: 'medium' })

    const viaChat = await getPolicy(app, `/chats/${chatIds[1]}`)
    expect(viaChat.body.scope).toEqual({ kind: 'project', id: projectId })
    expect(effectiveLevels(viaChat.body).questioning).toBe('medium')
    await postTurn(app, { chatId: chatIds[1], text: 'Explain terms' })
    expect(teachingPrompt(api.messages[0]!)).toContain(QUIZ_FIRST)
  })
})

function seedAttempt(learning: LearningStore, chatId: string): string {
  const problemId = randomUUID()
  learning.commitTurn(
    chatId,
    'Please give me a fresh practice problem.',
    { text: 'Problem', provider: 'anthropic', account: 'a@example.com', model: 'm' },
    [{ kind: 'problem', id: problemId, statement: 'Elect a leader', solution: 'hidden' }],
  )
  const attempt = learning.practiceAction(chatId, problemId, {
    action: 'submit',
    response: 'Highest term wins',
  })?.attempt
  if (attempt === undefined) throw new Error('expected an attempt')
  return attempt.id
}

describe('policy precedence and write validation (#136)', () => {
  it('resolves learner over adapted over generated over default', async () => {
    const { app, learning } = await harness()
    const chat = await createChat(app)
    const scope = { kind: 'chat' as const, id: chat.id }
    const attemptId = seedAttempt(learning, chat.id)

    const generated = learning.policy.write(
      scope,
      {
        scope: {
          depth: { generated: { level: 'standard', citedIds: [attemptId] } },
          guidance: { generated: { level: 'guided_problem', citedIds: [attemptId] } },
          hint_start: { generated: { level: 'worked_step', citedIds: [attemptId] } },
        },
        tags: {},
      },
      { trigger: 'generated', model: 'claude-sonnet-5-5', analysis: 'background entry' },
    )
    expect(generated.ok).toBe(true)
    const adapted = learning.policy.write(
      scope,
      {
        scope: {
          depth: { generated: { level: 'standard', citedIds: [attemptId] } },
          guidance: {
            generated: { level: 'guided_problem', citedIds: [attemptId] },
            adapted: { level: 'completion', citedIds: [attemptId] },
          },
          hint_start: { generated: { level: 'worked_step', citedIds: [attemptId] } },
        },
        tags: {},
      },
      { trigger: 'adapted' },
    )
    expect(adapted.ok).toBe(true)
    await setOverride(app, `/chats/${chat.id}`, { dial: 'hint_start', level: 'nudge' })

    const { body } = await getPolicy(app, `/chats/${chat.id}`)
    expect(
      body.dials.map(({ dial, level, source, citedIds }) => ({ dial, level, source, citedIds })),
    ).toEqual([
      { dial: 'guidance', level: 'completion', source: 'adapted', citedIds: [attemptId] },
      { dial: 'sequence', level: 'explain_first', source: 'default', citedIds: [] },
      { dial: 'hint_start', level: 'nudge', source: 'learner', citedIds: [] },
      { dial: 'questioning', level: 'low', source: 'default', citedIds: [] },
      { dial: 'depth', level: 'standard', source: 'generated', citedIds: [attemptId] },
    ])
    expect(
      body.changes.map(({ trigger, dial, source, from, to }) => [trigger, dial, source, from, to]),
    ).toEqual([
      ['override', 'hint_start', 'learner', null, 'nudge'],
      ['adapted', 'guidance', 'adapted', null, 'completion'],
      ['generated', 'guidance', 'generated', null, 'guided_problem'],
      ['generated', 'hint_start', 'generated', null, 'worked_step'],
      ['generated', 'depth', 'generated', null, 'standard'],
    ])
  })

  it('rejects invalid writes and keeps the previous snapshot', async () => {
    const { app, learning } = await harness()
    const chat = await createChat(app)
    const scope = { kind: 'chat' as const, id: chat.id }
    const attemptId = seedAttempt(learning, chat.id)
    const before = (await getPolicy(app, `/chats/${chat.id}`)).body.snapshotId
    const cited = { citedIds: [attemptId] }

    const rejected = [
      learning.policy.write(
        scope,
        { scope: { depth: { generated: { level: 'deep', ...cited } } }, tags: {} },
        { trigger: 'generated', model: 'm' },
      ),
      learning.policy.write(
        scope,
        { scope: { questioning: { generated: { level: 'none', ...cited } } }, tags: {} },
        { trigger: 'generated', model: 'm' },
      ),
      learning.policy.write(
        scope,
        { scope: { questioning: { adapted: { level: 'none', ...cited } } }, tags: {} },
        { trigger: 'adapted' },
      ),
      learning.policy.write(
        scope,
        { scope: { depth: { generated: { level: 'standard', citedIds: [] } } }, tags: {} },
        { trigger: 'generated', model: 'm' },
      ),
      learning.policy.write(
        scope,
        { scope: { depth: { adapted: { level: 'standard', citedIds: ['nope'] } } }, tags: {} },
        { trigger: 'adapted' },
      ),
      learning.policy.write(
        scope,
        { scope: {}, tags: { raft: { depth: { adapted: { level: 'standard', ...cited } } } } },
        { trigger: 'adapted' },
      ),
      learning.policy.write(
        scope,
        { scope: { depth: { generated: { level: 'standard', ...cited } } }, tags: {} },
        { trigger: 'generated' },
      ),
      learning.policy.write(
        scope,
        { scope: {}, tags: {} },
        {
          trigger: 'rewritten' as never,
        },
      ),
    ]

    expect(rejected.map(({ ok }) => ok)).toEqual(rejected.map(() => false))
    expect((await getPolicy(app, `/chats/${chat.id}`)).body.snapshotId).toBe(before)
  })
})

const NOTE = 'record_teaching_note'

function toolNames(request: { body: Record<string, unknown> }): string[] {
  const tools = (request.body.tools ?? []) as { name: string }[]
  return tools.map(({ name }) => name).filter((name) => name !== '__pi_deferred_placeholder__')
}

describe('sticky chat override via the teaching note (#136)', () => {
  it('records a "from now on" request as an override with a Noted frame and undo', async () => {
    const api = mockAnthropicApi({
      messages: (_request, index) =>
        sseResponse(
          index === 0
            ? textThenTools('Got it — I will quiz you first from now on.', [
                {
                  name: NOTE,
                  input: {
                    kind: 'override',
                    dial: 'questioning',
                    level: 'medium',
                    quote: 'from now on, quiz me before you explain',
                  },
                },
              ])
            : assistantReply('What do you think a trie stores?'),
        ),
    })
    const { app } = await harness()
    const chat = await createChat(app)

    const frames = await turnFrames(app, {
      chatId: chat.id,
      text: 'From now on, quiz me before you explain anything.',
    })

    expect(toolNames(api.messages[0]!)).toContain(NOTE)
    expect(frames.map(({ event }) => event).slice(-2)).toEqual(['noted', 'done'])
    const noted = frames.at(-2)!.data
    expect(noted).toEqual({
      id: expect.any(String),
      kind: 'override',
      scope: 'chat',
      dial: 'questioning',
      level: 'medium',
      undone: false,
    })
    expect(frames.at(-1)!.data.text).toBe('Got it — I will quiz you first from now on.')
    expect(effectiveLevels((await getPolicy(app, `/chats/${chat.id}`)).body).questioning).toBe(
      'medium',
    )
    const messages = await chatMessages(app, chat.id)
    expect(messages[1]).toMatchObject({ notes: [noted] })

    await postTurn(app, { chatId: chat.id, text: 'Explain tries' })
    expect(teachingPrompt(api.messages[1]!)).toContain(QUIZ_FIRST)

    const undone = await undoNote(app, chat.id, String(noted.id))
    expect(undone.status).toBe(200)
    expect(undone.body).toMatchObject({ id: noted.id, undone: true })
    const after = await getPolicy(app, `/chats/${chat.id}`)
    expect(after.body.dials.find(({ dial }) => dial === 'questioning')).toMatchObject({
      level: 'low',
      source: 'default',
      locked: false,
    })
    expect((await chatMessages(app, chat.id))[1]).toMatchObject({
      notes: [{ id: noted.id, undone: true }],
    })
  })

  it('restores the earlier override when a note replacing it is undone', async () => {
    mockAnthropicApi({
      messages: () =>
        sseResponse(
          textThenTools('Noted.', [
            {
              name: NOTE,
              input: {
                kind: 'override',
                dial: 'depth',
                level: 'stepwise',
                quote: 'always go step by step',
              },
            },
          ]),
        ),
    })
    const { app } = await harness()
    const chat = await createChat(app)
    await setOverride(app, `/chats/${chat.id}`, { dial: 'depth', level: 'standard' })

    const frames = await turnFrames(app, {
      chatId: chat.id,
      text: 'Please always go step by step.',
    })
    const noted = frames.find(({ event }) => event === 'noted')!.data
    await undoNote(app, chat.id, String(noted.id))

    const { body } = await getPolicy(app, `/chats/${chat.id}`)
    expect(body.dials.find(({ dial }) => dial === 'depth')).toMatchObject({
      level: 'standard',
      source: 'learner',
    })
  })

  it('keeps one-off requests per-turn and drops notes that do not quote the learner', async () => {
    const replies = [
      { quote: 'just explain this one', text: 'Just explain this one, no question please.' },
      { quote: 'from now on skip the questions', text: 'Can you explain quorum reads?' },
    ]
    mockAnthropicApi({
      messages: (_request, index) =>
        sseResponse(
          textThenTools('Here is the explanation.', [
            {
              name: NOTE,
              input: {
                kind: 'override',
                dial: 'questioning',
                level: 'none',
                quote: replies[index]!.quote,
              },
            },
          ]),
        ),
    })
    const { app } = await harness()
    const chat = await createChat(app)
    const before = (await getPolicy(app, `/chats/${chat.id}`)).body.snapshotId

    for (const reply of replies) {
      const frames = await turnFrames(app, { chatId: chat.id, text: reply.text })
      expect(frames.map(({ event }) => event)).not.toContain('noted')
      expect(frames.at(-1)).toMatchObject({
        event: 'done',
        data: { text: 'Here is the explanation.' },
      })
    }
    expect((await getPolicy(app, `/chats/${chat.id}`)).body.snapshotId).toBe(before)
  })

  it('records at most one teaching note per turn', async () => {
    mockAnthropicApi({
      messages: () =>
        sseResponse(
          textThenTools('Noted both.', [
            {
              name: NOTE,
              input: {
                kind: 'override',
                dial: 'depth',
                level: 'stepwise',
                quote: 'from now on go step by step',
              },
            },
            {
              name: NOTE,
              input: {
                kind: 'override',
                dial: 'questioning',
                level: 'high',
                quote: 'from now on go step by step',
              },
            },
          ]),
        ),
    })
    const { app } = await harness()
    const chat = await createChat(app)

    const frames = await turnFrames(app, {
      chatId: chat.id,
      text: 'From now on go step by step and quiz me a lot.',
    })

    expect(frames.filter(({ event }) => event === 'noted')).toHaveLength(1)
    const levels = effectiveLevels((await getPolicy(app, `/chats/${chat.id}`)).body)
    expect([levels.depth, levels.questioning]).toEqual(['stepwise', 'low'])
  })

  it('is not offered on Focus refresh or structured practice and feedback turns', async () => {
    const api = mockAnthropicApi({
      messages: () => sseResponse(assistantReply(JSON.stringify({ claims: [], nextStep: null }))),
    })
    const { app } = await harness()
    const chat = await createChat(app)
    await postTurn(app, { chatId: chat.id, text: 'Explain heaps' })

    await app.request(`http://127.0.0.1/chats/${chat.id}/focus/refresh`, { method: 'POST' })

    expect(toolNames(api.messages[0]!)).toEqual(['ask_check_question', 'correct_feedback', NOTE])
    for (const request of api.messages.slice(1)) {
      expect(toolNames(request)).not.toContain(NOTE)
    }
  })
})
