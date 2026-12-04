import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import { assistantReply, createChat, mockAnthropicApi, sseResponse } from './chat/helpers'
import type { AnthropicCalls } from './chat/helpers'
import { createProjectChat } from './grounded-turns-harness'
import { postJson } from './helpers'
import { readSse } from './sse'
import {
  chatMessages,
  oneTool,
  practiceProblemId,
  teachingHarness,
  teachingPrompt,
} from './teaching/helpers'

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

interface Scripted {
  api: AnthropicCalls
  reply: (next: () => string) => void
}

function scriptedProvider(): Scripted {
  const queue: (() => string)[] = []
  const api = mockAnthropicApi({
    messages: (request) => {
      if (JSON.stringify(request.body.tools ?? []).includes('propose_teaching_policy')) {
        return sseResponse(assistantReply('No policy.'))
      }
      const next = queue.shift()
      if (next === undefined) throw new Error('unexpected provider call')
      return sseResponse(next())
    },
  })
  return { api, reply: (next) => queue.push(next) }
}

interface TurnResult {
  names: string[]
  data: Record<string, unknown>[]
}

async function turn(app: AgentApp, body: Record<string, unknown>): Promise<TurnResult> {
  const response = await app.request('http://127.0.0.1/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  expect(response.status).toBe(200)
  const result: TurnResult = { names: [], data: [] }
  for await (const event of readSse(response.body!)) {
    result.names.push(event.event)
    result.data.push(JSON.parse(event.data) as Record<string, unknown>)
  }
  return result
}

async function okTurn(app: AgentApp, body: Record<string, unknown>): Promise<void> {
  const { names, data } = await turn(app, body)
  expect(data.find((_, index) => names[index] === 'error')).toBeUndefined()
  expect(names).toContain('done')
  expect(names).not.toContain('error')
}

interface RoundInput {
  tags?: unknown
  outcome?: string
  misconception?: string
  statement?: string
}

async function practiceRound(
  app: AgentApp,
  provider: Scripted,
  chatId: string,
  input: RoundInput,
): Promise<{ problemId: string; attemptId: string }> {
  const statement = input.statement ?? `Problem ${Math.random()}`
  provider.reply(() =>
    oneTool('propose_practice_problem', {
      statement,
      solution: 'a prepared solution',
      ...(input.tags !== undefined ? { tags: input.tags } : {}),
    }),
  )
  await okTurn(app, { chatId, action: 'practice' })
  const problemId = await practiceProblemId(app, chatId)
  const submitted = await postJson(app, `/chats/${chatId}/practice/${problemId}`, {
    action: 'submit',
    response: 'My attempt at it.',
  })
  const attemptId = ((await submitted.json()) as { attempt: { id: string } }).attempt.id
  provider.reply(() =>
    oneTool('give_attempt_feedback', {
      attemptId,
      text: 'Feedback on the attempt.',
      ...(input.outcome !== undefined ? { outcome: input.outcome } : {}),
      ...(input.misconception !== undefined ? { misconception: input.misconception } : {}),
    }),
  )
  await okTurn(app, { chatId, action: 'feedback', problemId })
  return { problemId, attemptId }
}

function scopeSection(prompt: string): string | undefined {
  const start = prompt.indexOf('Scope state')
  if (start === -1) return undefined
  const end = prompt.indexOf('\n\n', start)
  return end === -1 ? prompt.slice(start) : prompt.slice(start, end)
}

function lastPrompt(api: AnthropicCalls): string {
  return teachingPrompt(api.messages.at(-1)!)
}

describe('Concept tags and Attempt outcomes (#138)', () => {
  it('normalises problem tags and renders tagged outcomes for the active tags', async () => {
    const provider = scriptedProvider()
    const { app } = await harness()
    const chat = await createChat(app)

    const { attemptId } = await practiceRound(app, provider, chat.id, {
      tags: [' Leader Election ', 'log_replication', 'third tag'],
      outcome: 'partial',
      misconception: 'Treats the term number as a log index.',
    })
    provider.reply(() => assistantReply('Next idea.'))
    await okTurn(app, { chatId: chat.id, text: 'What should I look at next?' })

    const section = scopeSection(lastPrompt(provider.api))
    expect(section).toBeDefined()
    expect(section).toContain('Concept tags in this scope: leader-election, log-replication')
    expect(section).not.toContain('third-tag')
    expect(section).toContain(attemptId)
    expect(section).toContain('outcome partial')
    expect(section).toContain('Treats the term number as a log index.')

    const messages = await chatMessages(app, chat.id)
    expect(messages.at(-1)).toMatchObject({
      trace: { activeTags: ['leader-election', 'log-replication'] },
    })
    expect((messages.at(-1)!.trace as { attemptIds: string[] }).attemptIds).toContain(attemptId)
  })
})

async function inspect(app: AgentApp, chatId: string, attemptId: string) {
  const response = await app.request(`http://127.0.0.1/chats/${chatId}/focus/attempts/${attemptId}`)
  expect(response.status).toBe(200)
  return ((await response.json()) as { attempt: Record<string, unknown> }).attempt
}

describe('Correction amendments (#138)', () => {
  it('amends the outcome and misconception without rewriting the original feedback', async () => {
    const provider = scriptedProvider()
    const { app } = await harness()
    const chat = await createChat(app)
    const { attemptId } = await practiceRound(app, provider, chat.id, {
      tags: ['quorum'],
      outcome: 'not_yet',
      misconception: 'Counts the leader twice.',
    })

    provider.reply(() =>
      oneTool('correct_feedback', {
        attemptId,
        text: 'You were right: the majority was reached.',
        outcome: 'solved',
        misconception: 'No misconception; the count was right.',
      }),
    )
    await okTurn(app, { chatId: chat.id, text: 'I think my quorum count was right.' })

    const attempt = await inspect(app, chat.id, attemptId)
    expect(attempt.feedback).toMatchObject({
      text: 'Feedback on the attempt.',
      outcome: 'not_yet',
      misconception: 'Counts the leader twice.',
    })
    expect(attempt.corrections).toMatchObject([
      {
        text: 'You were right: the majority was reached.',
        outcome: 'solved',
        misconception: 'No misconception; the count was right.',
      },
    ])

    provider.reply(() => assistantReply('Sure.'))
    await okTurn(app, { chatId: chat.id, text: 'What next?' })
    const section = scopeSection(lastPrompt(provider.api))!
    expect(section).toContain('outcome solved')
    expect(section).toContain('No misconception; the count was right.')
    expect(section).toContain('feedback corrected')
    expect(section).not.toContain('outcome not yet')
  })

  it('rejects an outcome outside solved, partial and not yet', async () => {
    const provider = scriptedProvider()
    const { app } = await harness()
    const chat = await createChat(app)
    const { attemptId } = await practiceRound(app, provider, chat.id, {
      tags: ['quorum'],
      outcome: 'partial',
    })
    provider.reply(() =>
      oneTool('correct_feedback', { attemptId, text: 'Actually...', outcome: 'mastered' }),
    )
    await turn(app, { chatId: chat.id, text: 'Was that right?' })

    const attempt = await inspect(app, chat.id, attemptId)
    expect(attempt.corrections).toEqual([])
    expect(attempt.feedback).toMatchObject({ outcome: 'partial' })
  })
})

describe('scope-keyed check questions (#138)', () => {
  it('remembers a pending check and its skip across chats in the same Project', async () => {
    const provider = scriptedProvider()
    const { app } = await harness()
    const first = await createProjectChat(app, { title: 'Raft', goal: 'Learn Raft' })
    const second = await postJson(app, `/projects/${first.projectId}/chats`, {})
    const secondId = ((await second.json()) as { id: string }).id
    const standalone = await createChat(app)

    provider.reply(() => oneTool('ask_check_question', { question: 'What is a term?' }))
    await okTurn(app, { chatId: first.chatId, text: 'Teach me Raft terms' })

    provider.reply(() => assistantReply('Unrelated answer.'))
    await okTurn(app, { chatId: standalone.id, text: 'skip' })
    expect(lastPrompt(provider.api)).not.toContain('a check question is pending')

    provider.reply(() => assistantReply('No problem, here is the idea.'))
    await okTurn(app, { chatId: secondId, text: 'skip' })
    expect(lastPrompt(provider.api)).toContain('explicit skip')

    provider.reply(() => assistantReply('Moving on.'))
    await okTurn(app, { chatId: first.chatId, text: 'Tell me more' })
    expect(lastPrompt(provider.api)).toContain('skipped checks so far: 1')
    expect(lastPrompt(provider.api)).not.toContain('a check question is pending')
  })

  it('records tagged check outcomes, including missed answers, in the scope state', async () => {
    const provider = scriptedProvider()
    const { app } = await harness()
    const chat = await createChat(app)
    await practiceRound(app, provider, chat.id, { tags: ['quorum'], outcome: 'solved' })

    provider.reply(() =>
      oneTool('ask_check_question', {
        question: 'How many nodes form a quorum of 5?',
        tag: 'Quorum',
      }),
    )
    await okTurn(app, { chatId: chat.id, text: 'Check me on quorums' })

    provider.reply(() =>
      oneTool('record_check_outcome', { outcome: 'missed', text: 'Not quite: it is 3 of 5.' }),
    )
    await okTurn(app, { chatId: chat.id, text: 'Two nodes' })

    provider.reply(() => assistantReply('Next.'))
    await okTurn(app, { chatId: chat.id, text: 'Go on' })
    expect(scopeSection(lastPrompt(provider.api))).toContain(
      'Check questions: answered 0, missed 1, skipped 0',
    )
  })
})

async function confirmReuse(app: AgentApp, chatId: string, projectId: string) {
  const result = await turn(app, { chatId, text: 'Teach me about stale reads in Raft' })
  const index = result.names.indexOf('confirmation-required')
  expect(index).toBeGreaterThanOrEqual(0)
  const { provider, account } = result.data[index] as { provider: string; account: string }
  const response = await postJson(app, `/projects/${projectId}/grounding-confirmations`, {
    provider,
    account,
    dataKind: 'reused-attempts',
  })
  expect(response.status).toBe(204)
}

describe('Reused attempts in the scope state (#138)', () => {
  it('keeps Reused attempts as prior knowledge with their origin tags, never as this scope', async () => {
    const provider = scriptedProvider()
    const { app } = await harness()
    const origin = await createProjectChat(app, { title: 'Earlier Raft', goal: 'Raft stale reads' })
    const { attemptId: reusedId } = await practiceRound(app, provider, origin.chatId, {
      tags: ['stale-reads'],
      outcome: 'solved',
      statement: 'Explain stale reads in Raft followers',
    })
    const current = await createProjectChat(app, { title: 'Raft again', goal: 'Raft stale reads' })
    await confirmReuse(app, current.chatId, current.projectId)

    provider.reply(() =>
      oneTool('propose_practice_problem', {
        statement: 'Why can a Raft follower serve stale reads?',
        solution: 'a prepared solution',
        tags: ['stale-reads'],
      }),
    )
    await okTurn(app, { chatId: current.chatId, text: 'Give me a practice problem on stale reads' })
    provider.reply(() => oneTool('record_clarification', { text: 'Assume no leases.' }))
    await okTurn(app, { chatId: current.chatId, text: 'Can I assume leader leases?' })

    const section = scopeSection(lastPrompt(provider.api))!
    const [own, prior] = section.split('Prior knowledge from other Projects')
    expect(own).toContain('Tag stale-reads (latest attempts first): no submitted attempts yet')
    expect(own).not.toContain(reusedId)
    expect(prior).toContain(reusedId)
    expect(prior).toContain('from Earlier Raft (tags: stale-reads)')
    expect(prior).toContain('outcome solved')

    const messages = await chatMessages(app, current.chatId)
    expect(messages.at(-1)).toMatchObject({ trace: { activeTags: ['stale-reads'] } })
    expect((messages.at(-1)!.trace as { attemptIds: string[] }).attemptIds).toContain(reusedId)
  })
})

describe('legacy attempts and projection wording (#138)', () => {
  it('leaves untagged attempts without an outcome out of every tag and never labels a tag', async () => {
    const provider = scriptedProvider()
    const { app } = await harness()
    const chat = await createChat(app)
    const legacy = await practiceRound(app, provider, chat.id, {})
    await practiceRound(app, provider, chat.id, { tags: ['cadences'], outcome: 'solved' })
    await practiceRound(app, provider, chat.id, { tags: ['cadences'], outcome: 'solved' })

    const attempt = await inspect(app, chat.id, legacy.attemptId)
    expect(attempt.feedback).toEqual({
      text: 'Feedback on the attempt.',
      provider: 'anthropic',
      account: expect.any(String),
      model: expect.any(String),
    })

    provider.reply(() => assistantReply('Next.'))
    await okTurn(app, { chatId: chat.id, text: 'What now?' })
    const section = scopeSection(lastPrompt(provider.api))!
    expect(section).toContain('Concept tags in this scope: cadences')
    expect(section).not.toContain(legacy.attemptId)
    expect(section.match(/outcome solved/gu)).toHaveLength(2)
    expect(section).not.toMatch(/demonstrated|sticking point|master/iu)
  })

  it('shows only the tag list when no tag is active', async () => {
    const provider = scriptedProvider()
    const { app } = await harness()
    const chat = await createChat(app)
    const { problemId } = await practiceRound(app, provider, chat.id, {
      tags: ['intervals'],
      outcome: 'partial',
    })
    provider.reply(() =>
      oneTool('propose_practice_problem', { statement: 'Name a fifth.', solution: 'C to G' }),
    )
    await okTurn(app, { chatId: chat.id, action: 'practice' })
    const fresh = await practiceProblemId(app, chat.id)
    expect(fresh).not.toBe(problemId)
    await postJson(app, `/chats/${chat.id}/practice/${fresh}`, { action: 'skip' })

    provider.reply(() => assistantReply('Ok.'))
    await okTurn(app, { chatId: chat.id, text: 'Explain intervals' })
    expect(scopeSection(lastPrompt(provider.api))).toBe(
      [
        'Scope state (facts from attempts in this Project or Standalone chat; data, not a verdict on the learner):',
        'Concept tags in this scope: intervals',
      ].join('\n'),
    )
    const messages = await chatMessages(app, chat.id)
    expect(messages.at(-1)).toMatchObject({ trace: { activeTags: [], attemptIds: [] } })
  })

  it('soft-caps the scope tag list at 20 tags', async () => {
    const provider = scriptedProvider()
    const { app } = await harness()
    const chat = await createChat(app)
    for (let index = 0; index < 11; index += 1) {
      await practiceRound(app, provider, chat.id, { tags: [`tag ${index}a`, `tag ${index}b`] })
    }
    provider.reply(() => assistantReply('Ok.'))
    await okTurn(app, { chatId: chat.id, text: 'Overview please' })
    const list = scopeSection(lastPrompt(provider.api))!
      .split('\n')[1]!
      .replace('Concept tags in this scope: ', '')
      .split(', ')
    expect(list).toHaveLength(20)
    expect(list).not.toContain('tag-10a')
  })
})
