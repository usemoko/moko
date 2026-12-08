import { PROFILE_OBSERVED_CAP, PROFILE_STATED_CAP } from '@moko/agent-contract/learner-profile'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import { assistantReply, createChat, mockAnthropicApi, sseResponse } from './chat/helpers'
import type { MessagesRequest } from './chat/helpers'
import {
  ADAPTIVE_CONTEXT_TOKEN_BUDGET,
  adaptiveContextAtCap,
  BUDGETED_SECTIONS,
  expectAtMostOneGenerationCallPerScope,
  expectNoGenerationCall,
  expectNoPreparedSolution,
  expectOneProviderCallPerTurn,
  requestsDuring,
  TURN_MODES,
} from './teaching/gates'
import {
  backgroundTick,
  editGoal,
  generationProvider,
  grantReuse,
  isGeneration,
  proposal,
  reuseScope,
  scopeByTitle,
  textTurn,
} from './teaching/generation'
import { oneTool, postTurn, practiceProblemId, teachingHarness } from './teaching/helpers'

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

const STATEMENT = 'What is 2+2?'
const SOLUTION = 'prepared-solution-gate-four'

async function practiceAction(
  app: AgentApp,
  chatId: string,
  problemId: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const response = await app.request(`http://127.0.0.1/chats/${chatId}/practice/${problemId}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return (await response.json()) as Record<string, unknown>
}

async function submit(app: AgentApp, chatId: string, problemId: string): Promise<string> {
  const body = await practiceAction(app, chatId, problemId, {
    action: 'submit',
    response: 'Four, because two pairs make four.',
  })
  return (body as { attempt: { id: string } }).attempt.id
}

function scripted(replies: ((request: MessagesRequest) => Response)[]) {
  return mockAnthropicApi({ messages: (request, index) => replies[index]!(request) })
}

const proposeProblem = () =>
  sseResponse(oneTool('propose_practice_problem', { statement: STATEMENT, solution: SOLUTION }))

describe('L0 gate: provider calls per ordinary turn (#137)', () => {
  it('makes exactly one provider call on every ordinary turn mode', async () => {
    let attemptId = ''
    const api = scripted([
      () => sseResponse(assistantReply('A short explanation.')),
      () => sseResponse(oneTool('ask_check_question', { question: 'What is 1+1?' })),
      proposeProblem,
      () => sseResponse(oneTool('record_clarification', { text: 'Whole numbers only.' })),
      () => sseResponse(oneTool('give_attempt_feedback', { attemptId, text: 'Right reasoning.' })),
    ])
    const { app } = await harness()
    const chat = await createChat(app)

    await expectOneProviderCallPerTurn(api, () =>
      postTurn(app, { chatId: chat.id, text: 'Explain addition briefly' }),
    )
    await expectOneProviderCallPerTurn(api, () =>
      postTurn(app, { chatId: chat.id, text: 'Check me on that' }),
    )
    await expectOneProviderCallPerTurn(api, () =>
      postTurn(app, { chatId: chat.id, action: 'practice' }),
    )
    const problemId = await practiceProblemId(app, chat.id)
    await expectOneProviderCallPerTurn(api, () =>
      postTurn(app, { chatId: chat.id, text: 'Are negative numbers allowed?' }),
    )
    attemptId = await submit(app, chat.id, problemId)
    await expectOneProviderCallPerTurn(api, () =>
      postTurn(app, { chatId: chat.id, action: 'feedback', problemId }),
    )
    expect(api.messages).toHaveLength(5)
  })
})

describe('L0 gate: no Prepared solution in outbound requests (#137)', () => {
  it('keeps the Prepared solution out of every request while the problem is unfinished', async () => {
    const api = scripted([
      () => sseResponse(assistantReply('A short explanation.')),
      proposeProblem,
      () => sseResponse(oneTool('record_clarification', { text: 'Whole numbers only.' })),
      () => sseResponse(oneTool('offer_hint', { text: 'Count on from two.' })),
      () => sseResponse(assistantReply('You left off on the addition problem.')),
      () => sseResponse(oneTool('ask_check_question', { question: 'What is 1+1?' })),
    ])
    const { app } = await harness()
    const chat = await createChat(app)

    await postTurn(app, { chatId: chat.id, text: 'Explain addition briefly' })
    await postTurn(app, { chatId: chat.id, action: 'practice' })
    const problemId = await practiceProblemId(app, chat.id)
    await postTurn(app, { chatId: chat.id, text: 'Are negative numbers allowed?' })
    await postTurn(app, { chatId: chat.id, text: 'Can I get a hint?' })
    await practiceAction(app, chat.id, problemId, { action: 'leave', draft: 'two and two' })
    await postTurn(app, { chatId: chat.id, text: 'Remind me where I left off' })
    await postTurn(app, { chatId: chat.id, text: 'Check me on addition' })

    expect(api.messages).toHaveLength(6)
    expectNoPreparedSolution(api.messages, [SOLUTION])
  })
})

describe('L0 gate: adaptive context token budget (#137)', () => {
  it('keeps the budgeted sections within 1,500 tokens at their caps on every turn mode', () => {
    expect(ADAPTIVE_CONTEXT_TOKEN_BUDGET).toBe(1_500)
    for (const mode of TURN_MODES) {
      const measured = adaptiveContextAtCap(mode)
      expect(measured.tokens, `${mode} turn`).toBeLessThanOrEqual(ADAPTIVE_CONTEXT_TOKEN_BUDGET)
    }
  })

  it('measures every registered section in at least one turn mode', () => {
    const rendered = new Set(TURN_MODES.flatMap((mode) => adaptiveContextAtCap(mode).sectionIds))
    for (const { id } of BUDGETED_SECTIONS) expect(rendered).toContain(id)
  })

  it('renders every active profile entry at the Stated and Observed caps at their longest', () => {
    const measured = adaptiveContextAtCap('normal')
    const ids = (from: number, count: number) =>
      Array.from({ length: count }, (_, n) => `${from + n}`.padStart(8, 'p'))
    for (const id of [...ids(0, PROFILE_STATED_CAP), ...ids(100, PROFILE_OBSERVED_CAP)]) {
      expect(measured.text).toContain(`- [${id}]`)
    }
  })

  it('measures the policy section with its longest dial sentences', () => {
    const measured = adaptiveContextAtCap('normal')
    expect(measured.text).toContain(
      'Before explaining, ask the learner to predict the answer or outcome in a sentence, then explain building on their prediction.',
    )
    expect(measured.text).toContain(
      'Ask at most one focused check question first, and only when the answer would change where teaching starts.',
    )
  })
})

function request(body: Record<string, unknown>): MessagesRequest {
  return { authorization: null, signal: null, body }
}

function generationScope(r: MessagesRequest): string | null {
  return typeof r.body.generationScope === 'string' ? r.body.generationScope : null
}

describe('L0 gate: generation calls per scope per trigger (#137)', () => {
  const teachingTurn = request({ system: 'teaching' })
  const project = request({ generationScope: 'project:1' })
  const standalone = request({ generationScope: 'chat:2' })

  it('accepts one generation call per scope alongside teaching calls', () => {
    expectAtMostOneGenerationCallPerScope([teachingTurn, project, standalone], generationScope)
    expectNoGenerationCall([teachingTurn], generationScope)
  })

  it('fails on a second generation call for the same scope in one trigger', () => {
    expect(() =>
      expectAtMostOneGenerationCallPerScope([project, teachingTurn, project], generationScope),
    ).toThrow(/project:1/u)
  })

  it('fails when a trigger that must not generate makes a generation call', () => {
    expect(() => expectNoGenerationCall([teachingTurn, standalone], generationScope)).toThrow(
      /chat:2/u,
    )
  })
})

describe('L0 gate: live generation triggers (#141)', () => {
  const liveScope = scopeByTitle({ 'Raft north': 'project:north', 'Raft south': 'project:south' })

  it('makes at most one generation call per scope for each trigger, beside one-call turns', async () => {
    const provider = generationProvider()
    const { app, learning } = await harness()
    const north = await reuseScope(
      app,
      learning,
      [{ statement: 'Raft log replication order', outcome: 'partial' }],
      { title: 'Raft north', goal: 'Raft log replication' },
    )
    const south = await reuseScope(
      app,
      learning,
      [{ statement: 'Raft log replication commit', outcome: 'partial' }],
      { title: 'Raft south', goal: 'Raft log replication' },
    )
    provider.generate(() =>
      proposal([{ dial: 'depth', level: 'standard', citedIds: north.attemptIds }]),
    )

    const consent = await requestsDuring(provider.api, async () => {
      await Promise.all([grantReuse(app, north), grantReuse(app, south)])
      await vi.waitFor(() => expect(provider.generationRequests()).toHaveLength(2))
      await backgroundTick()
    })
    expectAtMostOneGenerationCallPerScope(consent, liveScope)

    const turn = await requestsDuring(provider.api, () => textTurn(app, provider, north.chatId))
    expect(turn.filter((request) => !isGeneration(request))).toHaveLength(1)
    expectNoGenerationCall(turn, liveScope)

    const goalEdits = await requestsDuring(provider.api, async () => {
      await Promise.all([
        editGoal(app, north.projectId, 'Raft log replication again', 'Raft north'),
        editGoal(app, north.projectId, 'Raft log replication once more', 'Raft north'),
        editGoal(app, south.projectId, 'Raft log replication again', 'Raft south'),
      ])
      await vi.waitFor(() => expect(provider.generationRequests().length).toBeGreaterThan(2))
      await backgroundTick()
    })
    expectAtMostOneGenerationCallPerScope(goalEdits, liveScope)
  })
})
