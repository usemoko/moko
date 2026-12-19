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
        constitutionVersion: 'constitution-v2',
        rendererVersion: 'policy-renderer-v1',
        toolProtocolVersion: 'tool-protocol-v6',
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

describe('graph Project context', () => {
  it('includes the compact graph and expands only the suggested next milestone', () => {
    const milestones = Array.from({ length: 12 }, (_, index) => ({
      id: `m${index}`,
      outcome: `Outcome ${index}`,
      conceptTags: [`tag-${index}`],
      sources: [
        { title: `Source ${index}`, author: 'A. Author', url: `https://example.com/${index}` },
      ],
      requires: index === 0 ? [] : [`m${index - 1}`],
      ...(index === 11
        ? {
            steps: [
              {
                id: 's1',
                kind: 'practice' as const,
                text: 'Join two tables',
                conceptTags: ['joins'],
              },
              { id: 's2', kind: 'read' as const, text: 'Read the docs', conceptTags: ['joins'] },
            ],
          }
        : {}),
    }))
    const project = {
      id: '550e8400-e29b-41d4-a716-446655440000',
      title: 'Data engineering',
      goal: 'Learn PySpark',
      path: [],
      nextStep: null,
      createdAt: 0,
      goalHistory: [],
      graph: { milestones, suggestedNext: 'm11' },
      progress: {
        milestones: milestones.map((m, index) => ({
          id: m.id,
          status: index === 11 ? ('suggested-next' as const) : ('after' as const),
          shown: false,
          movedOn: false,
          available: index === 0 || index === 11,
          demonstratedTags: [],
          missingTags: m.conceptTags,
          after: index ? [`m${index - 1}`] : [],
        })),
      },
    }
    const { sections } = buildTeachingPrompt({ mode: 'normal', project })
    const section = sections.find(({ id }) => id === 'project')!.text
    expect(section).toContain('Milestone graph')
    expect(section).toContain('m0: Outcome 0')
    expect(section).toContain('Join two tables')
    expect(section).toContain('https://example.com/11')
    expect(section).not.toContain('https://example.com/0')
    expect(section.length).toBeLessThanOrEqual(SECTION_CAPS.project)
  })
})

describe('graph Project statuses and step state', () => {
  const milestone = (id: string, requires: string[] = [], extra = {}) => ({
    id,
    outcome: `Outcome ${id}`,
    conceptTags: [`tag-${id}`],
    sources: [],
    requires,
    ...extra,
  })
  const progressOf = (id: string, status: string, extra = {}) => ({
    id,
    status,
    shown: status === 'shown',
    movedOn: status === 'moved-on-not-shown',
    available: true,
    demonstratedTags: [],
    missingTags: [],
    after: [],
    ...extra,
  })
  const projectWith = (graph: unknown, progress: unknown) => ({
    id: '550e8400-e29b-41d4-a716-446655440000',
    title: 'Data engineering',
    goal: 'Learn PySpark',
    path: [],
    nextStep: null,
    createdAt: 0,
    goalHistory: [],
    graph,
    progress,
  })
  const sectionFor = (project: unknown) =>
    buildTeachingPrompt({ mode: 'normal', project: project as never }).sections.find(
      ({ id }) => id === 'project',
    )!.text

  it('says "Moved on, not shown yet" and gives the Suggested next its step state', () => {
    const steps = [
      { id: 's1', kind: 'practice', text: 'Filter a frame', conceptTags: ['tag-b'] },
      { id: 's2', kind: 'read', text: 'Read the guide', conceptTags: [] },
    ]
    const section = sectionFor(
      projectWith(
        { milestones: [milestone('a'), milestone('b', ['a'], { steps })], suggestedNext: 'b' },
        {
          milestones: [
            progressOf('a', 'moved-on-not-shown'),
            progressOf('b', 'suggested-next', {
              steps: [
                { id: 's1', state: 'attempted' },
                { id: 's2', state: 'not-started' },
              ],
            }),
          ],
          nextStepId: 's1',
        },
      ),
    )
    expect(section).toContain('a: Outcome a | tags tag-a | requires none | Moved on, not shown yet')
    expect(section).toContain('practice: Filter a frame (attempted)')
    expect(section).toContain('read: Read the guide (not started)')
  })

  it('flags a Suggested next that just became Shown, naming the choices', () => {
    const section = sectionFor(
      projectWith(
        {
          milestones: [milestone('a'), milestone('b', ['a']), milestone('c', ['a'])],
          suggestedNext: 'a',
        },
        {
          milestones: [
            progressOf('a', 'shown'),
            progressOf('b', 'available'),
            progressOf('c', 'available'),
          ],
          pickNext: {
            milestoneIds: ['b', 'c'],
            preselected: 'c',
            reason: 'Next in the drafted order',
          },
        },
      ),
    )
    expect(section).toContain(
      'The Suggested next, Outcome a, just became Shown. Choices for what is next: Outcome b; Outcome c (preselected).',
    )
  })

  it('does not flag a Suggested next the learner only moved on from', () => {
    const section = sectionFor(
      projectWith(
        { milestones: [milestone('a'), milestone('b', ['a'])], suggestedNext: 'a' },
        {
          milestones: [progressOf('a', 'moved-on-not-shown'), progressOf('b', 'available')],
          pickNext: { milestoneIds: ['b'], preselected: 'b', reason: 'Next in the drafted order' },
        },
      ),
    )
    expect(section).not.toContain('just became Shown')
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

async function promptsPerMode(tagged = false): Promise<{
  prompts: Record<'normal' | 'problem' | 'help' | 'feedback', string>
  messages: Record<string, unknown>[]
  attemptId: string
}> {
  let attemptId = ''
  const tags = tagged ? { tags: ['Addition'] } : {}
  const outcome = tagged ? { outcome: 'partial', misconception: 'Adds digits as strings.' } : {}
  const replies: ((request: MessagesRequest) => Response)[] = [
    ...(tagged
      ? [
          () =>
            sseResponse(
              oneTool('propose_practice_problem', {
                statement: 'What is 1+1?',
                solution: 'prepared-solution-two',
                ...tags,
              }),
            ),
          () =>
            sseResponse(
              oneTool('give_attempt_feedback', { attemptId, text: 'Close.', ...outcome }),
            ),
        ]
      : []),
    () => sseResponse(assistantReply('A short explanation.')),
    () =>
      sseResponse(
        oneTool('propose_practice_problem', {
          statement: 'What is 2+2?',
          solution: 'prepared-solution-four',
          ...tags,
        }),
      ),
    () => sseResponse(oneTool('record_clarification', { text: 'Whole numbers only.' })),
    () =>
      sseResponse(
        oneTool('give_attempt_feedback', { attemptId, text: 'Right reasoning.', ...outcome }),
      ),
  ]
  const api = mockAnthropicApi({ messages: (request, index) => replies[index]!(request) })
  const { app } = await harness()
  const chat = await createChat(app)

  if (tagged) {
    await postTurn(app, { chatId: chat.id, action: 'practice' })
    const warmup = await practiceProblemId(app, chat.id)
    attemptId = await submitAttempt(app, chat.id, warmup)
    await postTurn(app, { chatId: chat.id, action: 'feedback', problemId: warmup })
  }
  await postTurn(app, { chatId: chat.id, text: 'Explain addition briefly' })
  await postTurn(app, { chatId: chat.id, action: 'practice' })
  const problemId = await practiceProblemId(app, chat.id)
  await postTurn(app, { chatId: chat.id, text: 'Are negative numbers allowed?' })
  attemptId = await submitAttempt(app, chat.id, problemId)
  await postTurn(app, { chatId: chat.id, action: 'feedback', problemId })

  const [normal, problem, help, feedback] = api.messages
    .slice(-4)
    .map((request) => teachingPrompt(request))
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

  it('places the scope state after the topic and before the turn directive with active tags', async () => {
    const { prompts } = await promptsPerMode(true)
    for (const prompt of Object.values(prompts)) {
      const scope = prompt.indexOf('Scope state')
      expect(scope).toBeGreaterThan(prompt.indexOf('Standalone topic:'))
      expect(prompt.indexOf('Active concept tags: addition')).toBeGreaterThan(scope)
      expect(prompt.indexOf('Turn mode:')).toBeGreaterThan(scope)
    }
    expect(stableIds(prompts.normal)).toMatchSnapshot('normal with active tags')
    expect(stableIds(prompts.problem)).toMatchSnapshot('problem with active tags')
    expect(stableIds(prompts.help)).toMatchSnapshot('help with active tags')
    expect(stableIds(prompts.feedback)).toMatchSnapshot('feedback with active tags')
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
    expect(body.principles.filter(({ waivable }) => waivable)).toHaveLength(5)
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

  it('keeps the scope state within its cap, latest attempts first, and traces only those', () => {
    const tags = Array.from({ length: 20 }, (_, index) => `concept-${index}`)
    const byTag = tags.map((tag) => ({
      tag,
      checks: [],
      attempts: Array.from({ length: 5 }, (_, index) => ({
        attemptId: `${tag}-attempt-${index}`,
        problemId: `${tag}-problem-${index}`,
        help: 'assisted' as const,
        outcome: 'partial' as const,
        misconception: 'm'.repeat(150),
        corrected: false,
        reused: false,
      })),
    }))
    const scopeState = { tags, byTag, priorKnowledge: [], untagged: [] }

    const { sections, trace } = buildTeachingPrompt({
      mode: 'normal',
      activeTags: tags,
      scopeState,
    })

    const section = sections.find(({ id }) => id === 'scope-state')!
    expect(section.text.length).toBeLessThanOrEqual(SECTION_CAPS.scopeState)
    expect(trace.activeTags).toEqual(tags)
    expect(trace.attemptIds.slice(0, 3)).toEqual([
      'concept-0-attempt-4',
      'concept-0-attempt-3',
      'concept-0-attempt-2',
    ])
    expect(trace.attemptIds).not.toContain('concept-0-attempt-1')
    expect(trace.attemptIds).not.toContain('concept-19-attempt-4')
    for (const id of trace.attemptIds) expect(section.text).toContain(id)
  })

  it('is a pure function of its inputs with no provider dependence', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const { trace } = buildTeachingPrompt({ mode: 'help' })
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(trace).toEqual({
      constitutionVersion: TUTOR_CONSTITUTION_VERSION,
      rendererVersion: POLICY_RENDERER_VERSION,
      toolProtocolVersion: 'tool-protocol-v6',
      policySnapshotId: null,
      mode: 'help',
      activeTags: [],
      profileEntryIds: [],
      attemptIds: [],
    })
  })
})
