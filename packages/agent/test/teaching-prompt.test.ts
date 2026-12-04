import { DIAL_SENTENCES, POLICY_RENDERER_VERSION } from '@moko/learning/policy-renderer'
import { buildTeachingPrompt, SECTION_CAPS } from '@moko/learning/teaching'
import { TUTOR_CONSTITUTION, TUTOR_CONSTITUTION_VERSION } from '@moko/learning/tutor-constitution'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import { assistantReply, createChat, mockAnthropicApi, sseResponse } from './chat/helpers'
import type { MessagesRequest } from './chat/helpers'
import {
  chatMessages,
  oneTool,
  postTurn,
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

describe('message trace (#135)', () => {
  it('stores the trace on the assistant message and returns it over HTTP', async () => {
    mockAnthropicApi({ messages: () => sseResponse(assistantReply('A short explanation.')) })
    const { app } = await harness()
    const chat = await createChat(app)

    await postTurn(app, { chatId: chat.id, text: 'Explain B-trees briefly' })

    const messages = await chatMessages(app, chat.id)
    expect(messages[0]).not.toHaveProperty('trace')
    expect(messages[1]).toMatchObject({
      role: 'assistant',
      trace: {
        constitutionVersion: 'constitution-v1',
        rendererVersion: 'policy-renderer-v1',
        toolProtocolVersion: 'tool-protocol-v1',
        policySnapshotId: expect.any(String),
        mode: 'normal',
        activeTags: [],
        profileEntryIds: [],
        attemptIds: [],
      },
    })
    expect(JSON.stringify(messages[1])).not.toContain('You are Moko')
  })
})

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gu

function stableIds(text: string): string {
  return text.replace(UUID, '<id>')
}

async function submitAttempt(app: AgentApp, chatId: string, problemId: string): Promise<string> {
  const response = await app.request(`http://127.0.0.1/chats/${chatId}/practice/${problemId}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'submit', response: 'Four, because two pairs make four.' }),
  })
  const body = (await response.json()) as { attempt: { id: string } }
  return body.attempt.id
}

async function promptsPerMode(): Promise<{
  prompts: Record<'normal' | 'problem' | 'help' | 'feedback', string>
  messages: Record<string, unknown>[]
  attemptId: string
}> {
  let attemptId = ''
  const replies: ((request: MessagesRequest) => Response)[] = [
    () => sseResponse(assistantReply('A short explanation.')),
    () =>
      sseResponse(
        oneTool('propose_practice_problem', {
          statement: 'What is 2+2?',
          solution: 'prepared-solution-four',
        }),
      ),
    () => sseResponse(oneTool('record_clarification', { text: 'Whole numbers only.' })),
    () => sseResponse(oneTool('give_attempt_feedback', { attemptId, text: 'Right reasoning.' })),
  ]
  const api = mockAnthropicApi({ messages: (request, index) => replies[index]!(request) })
  const { app } = await harness()
  const chat = await createChat(app)

  await postTurn(app, { chatId: chat.id, text: 'Explain addition briefly' })
  await postTurn(app, { chatId: chat.id, action: 'practice' })
  const problemId = await practiceProblemId(app, chat.id)
  await postTurn(app, { chatId: chat.id, text: 'Are negative numbers allowed?' })
  attemptId = await submitAttempt(app, chat.id, problemId)
  await postTurn(app, { chatId: chat.id, action: 'feedback', problemId })

  const [normal, problem, help, feedback] = api.messages.map((request) => teachingPrompt(request))
  return {
    prompts: { normal: normal!, problem: problem!, help: help!, feedback: feedback! },
    messages: await chatMessages(app, chat.id),
    attemptId,
  }
}

describe('teaching prompt snapshots (#135)', () => {
  it('guards the Tutor constitution text with its version id', () => {
    expect({ version: TUTOR_CONSTITUTION_VERSION, text: TUTOR_CONSTITUTION }).toMatchSnapshot()
  })

  it('guards the dial sentence table with the renderer version', () => {
    expect({ version: POLICY_RENDERER_VERSION, sentences: DIAL_SENTENCES }).toMatchSnapshot()
  })

  it('assembles constitution, tool protocol, policy, data and directive per turn mode', async () => {
    const { prompts } = await promptsPerMode()
    for (const prompt of Object.values(prompts)) {
      expect(prompt.startsWith(TUTOR_CONSTITUTION)).toBe(true)
    }
    expect(stableIds(prompts.normal)).toMatchSnapshot('normal')
    expect(stableIds(prompts.problem)).toMatchSnapshot('problem')
    expect(stableIds(prompts.help)).toMatchSnapshot('help')
    expect(stableIds(prompts.feedback)).toMatchSnapshot('feedback')
  })

  it('renders only the dials whose modes include the turn mode', async () => {
    const { prompts } = await promptsPerMode()
    const sentences = (mode: keyof typeof prompts) =>
      Object.entries(DIAL_SENTENCES).flatMap(([dial, levels]) =>
        Object.values(levels)
          .filter((sentence) => prompts[mode].includes(sentence))
          .map(() => dial),
      )
    expect(sentences('normal')).toEqual(['sequence', 'questioning', 'depth'])
    expect(sentences('problem')).toEqual(['guidance'])
    expect(sentences('help')).toEqual(['hint_start'])
    expect(sentences('feedback')).toEqual(['depth'])
  })

  it('records the turn mode and rendered attempt ids on every assistant message', async () => {
    const { messages, attemptId } = await promptsPerMode()
    const traces = messages
      .filter((message) => message.role === 'assistant')
      .map((message) => message.trace as Record<string, unknown>)
    expect(traces.map((trace) => trace.mode)).toEqual(['normal', 'problem', 'help', 'feedback'])
    expect(traces.at(-1)).toMatchObject({ attemptIds: [attemptId] })
  })
})

describe('"How Moko always teaches" summary (#135)', () => {
  it('serves the constitution summary with its version and waivable principles', async () => {
    const { app } = await harness()

    const response = await app.request('http://127.0.0.1/teaching/constitution')

    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      version: string
      principles: { text: string; waivable: boolean }[]
    }
    expect(body.version).toBe(TUTOR_CONSTITUTION_VERSION)
    expect(body.principles.filter(({ waivable }) => waivable)).toHaveLength(3)
    expect(body.principles.some(({ text }) => /request/u.test(text))).toBe(true)
    expect(body.principles.some(({ text }) => /master/u.test(text))).toBe(true)
  })
})

function reusedAttempt(index: number) {
  return {
    attemptId: `attempt-${index}`,
    originProjectId: 'origin-project',
    originProject: 'Earlier Project',
    statement: `Problem ${index}: ${'s'.repeat(1_500)}`,
    response: `Response ${index}: ${'r'.repeat(1_500)}`,
    classification: 'independent' as const,
    help: [],
    feedback: null,
    corrections: [],
    directGoal: false,
  }
}

describe('teaching prompt section caps (#135)', () => {
  it('keeps the leading reused attempts that fit the section cap and traces only those', () => {
    const reusedAttempts = Array.from({ length: 12 }, (_, index) => reusedAttempt(index))
    const input = { mode: 'normal' as const, reusedAttempts }

    const first = buildTeachingPrompt(input)

    expect(buildTeachingPrompt(input)).toEqual(first)
    const reused = first.sections.find((section) => section.id === 'reused-attempts')!
    expect(reused.text.length).toBeLessThanOrEqual(SECTION_CAPS.reusedAttempts + 400)
    expect(first.trace.attemptIds.length).toBeGreaterThan(0)
    expect(first.trace.attemptIds.length).toBeLessThan(12)
    expect(first.trace.attemptIds).toEqual(
      reusedAttempts.slice(0, first.trace.attemptIds.length).map(({ attemptId }) => attemptId),
    )
    expect(reused.text).not.toContain('attempt-11')
  })

  it('cuts an oversized Project section at its cap', () => {
    const project = {
      id: '550e8400-e29b-41d4-a716-446655440000',
      title: 'Raft',
      goal: 'g'.repeat(SECTION_CAPS.project * 2),
      path: ['Read the paper'],
      nextStep: 'Read the paper',
      createdAt: 0,
      goalHistory: [],
    }
    const { sections } = buildTeachingPrompt({ mode: 'normal', project })
    const section = sections.find(({ id }) => id === 'project')!
    expect(section.text.length).toBe(SECTION_CAPS.project)
    expect(section.text.endsWith('…')).toBe(true)
  })

  it('is a pure function of its inputs with no provider dependence', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const { trace } = buildTeachingPrompt({ mode: 'help' })
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(trace).toEqual({
      constitutionVersion: TUTOR_CONSTITUTION_VERSION,
      rendererVersion: POLICY_RENDERER_VERSION,
      toolProtocolVersion: 'tool-protocol-v1',
      policySnapshotId: null,
      mode: 'help',
      activeTags: [],
      profileEntryIds: [],
      attemptIds: [],
    })
  })
})
