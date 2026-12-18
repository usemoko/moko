import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { sseResponse } from './chat/helpers'
import { harness } from './grounded-turns-harness'
import { toolReply } from './kimi-turn-helpers'
import { CHAT_COMPLETIONS_URL, kimiChatReply } from './kimi/helpers'
import { expectSseOk, readSse } from './sse'
import type { SseEvent } from './sse'

afterEach(() => {
  vi.unstubAllGlobals()
})

type App = Awaited<ReturnType<typeof harness>>['app']

async function send(app: App, path: string, body?: unknown): Promise<Response> {
  return app.request(`http://127.0.0.1${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

async function readProject(app: App, id: string): Promise<Record<string, any>> {
  const listed = (await (await app.request('http://127.0.0.1/projects')).json()) as {
    projects: Record<string, any>[]
  }
  return listed.projects.find((project) => project.id === id)!
}

async function pythonProject() {
  const context = await harness('kimi')
  const project = context.learning.createProject({
    title: 'Python',
    goal: 'learn python',
    path: ['Write small scripts'],
    nextStep: 'Write small scripts',
  })
  return { ...context, project }
}

describe('The set-a-direction banner', () => {
  it('stays hidden for that Project once dismissed, and only that Project', async () => {
    const { app, learning, project } = await pythonProject()
    const other = learning.createProject({
      title: 'Rust',
      goal: 'learn rust',
      path: [],
      nextStep: null,
    })
    expect((await readProject(app, project.id)).directionBanner).toBe('shown')

    const response = await send(app, `/projects/${project.id}/direction/banner/dismiss`)
    expect(response.status).toBe(200)

    expect((await readProject(app, project.id)).directionBanner).toBe('dismissed')
    expect((await readProject(app, other.id)).directionBanner).toBe('shown')
  })
})

const GIST_MARKER = "only the learner's own messages from earlier chats"

interface Script {
  gist?: string
  intake?: Record<string, unknown>
  submit_brief?: Record<string, unknown> | 'fail'
  draft_graph?: Record<string, unknown>
  chat?: string[]
}

type Seen = Record<string, Record<string, any>[]>

function scriptModel(script: Script): Seen {
  const seen: Seen = { chat: [], gist: [] }
  let chatTurn = 0
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url !== CHAT_COMPLETIONS_URL) throw new Error(`unexpected fetch: ${url}`)
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, any>
      const tools = JSON.stringify(body.tools ?? [])
      if (tools.includes('propose_teaching_policy')) return sseResponse(kimiChatReply('{}'))
      if (JSON.stringify(body.messages?.[0] ?? '').includes(GIST_MARKER)) {
        seen.gist!.push(body)
        return sseResponse(kimiChatReply(script.gist ?? 'No gist.'))
      }
      for (const name of ['record_intake', 'submit_brief', 'draft_graph'] as const) {
        if (tools.includes(`"${name}"`)) {
          ;(seen[name] ??= []).push(body)
          const args = name === 'record_intake' ? script.intake : script[name]
          if (args === undefined) throw new Error(`unscripted ${name}`)
          if (args === 'fail') return sseResponse(kimiChatReply('I would rather not.'))
          return sseResponse(toolReply(name, args))
        }
      }
      seen.chat!.push(body)
      const replies = script.chat ?? [kimiChatReply('OK.')]
      return sseResponse(replies[Math.min(chatTurn++, replies.length - 1)]!)
    }),
  )
  return seen
}

async function turn(app: App, body: Record<string, unknown>): Promise<SseEvent[]> {
  const response = await send(app, '/chat', body)
  expectSseOk(response)
  const events: SseEvent[] = []
  for await (const event of readSse(response.body as ReadableStream<Uint8Array>)) {
    events.push(event)
    if (event.event === 'done' || event.event === 'error') break
  }
  return events
}

function systemPrompt(body: Record<string, any>): string {
  const first = body.messages?.[0]
  return first?.role === 'system' ? String(first.content) : ''
}

function toolNames(body: Record<string, any>): string[] {
  return ((body.tools ?? []) as { function: { name: string } }[]).map((tool) => tool.function.name)
}

async function startPlan(app: App, projectId: string): Promise<{ id: string; title: string }> {
  const response = await send(app, `/projects/${projectId}/direction/plan`)
  expect(response.status).toBe(201)
  return (await response.json()) as { id: string; title: string }
}

describe('The planning chat', () => {
  it('is an ordinary Project chat titled "Setting a direction", reused until it proposes', async () => {
    const { app, project } = await pythonProject()

    const chat = await startPlan(app, project.id)
    expect(chat.title).toBe('Setting a direction')
    expect((await startPlan(app, project.id)).id).toBe(chat.id)
    expect((await readProject(app, project.id)).directionPlan).toMatchObject({
      chatId: chat.id,
      stage: 'questions',
      lessEvidence: false,
    })
  })

  it('opens with one open-questions turn and no problem or check tools', async () => {
    const { app, project } = await pythonProject()
    const seen = scriptModel({ chat: [kimiChatReply("What's this for? Say skip to any.")] })
    const chat = await startPlan(app, project.id)

    const events = await turn(app, { chatId: chat.id, action: 'plan' })

    expect(events.at(-1)?.event).toBe('done')
    expect(seen.gist).toHaveLength(0)
    expect(seen.chat).toHaveLength(1)
    expect(toolNames(seen.chat![0]!)).toEqual([])
    expect(systemPrompt(seen.chat![0]!)).toContain('skip')
    expect((await readProject(app, project.id)).directionPlan.stage).toBe('answers')
  })

  it("confirms a gist built only from the learner's own messages in earlier chats", async () => {
    const { app, learning, project } = await pythonProject()
    const earlier = learning.createChat(project.id)
    const reply = { provider: 'kimi-coding', account: 'default', model: 'k3' }
    learning.commitTurn(earlier.id, 'I use pandas at work every day.', {
      ...reply,
      text: 'TUTOR-ONLY: pandas groupby is lazy-ish.',
    })
    learning.commitTurn(earlier.id, 'I only get five hours a week.', {
      ...reply,
      text: 'TUTOR-ONLY: noted.',
    })
    const seen = scriptModel({
      gist: 'Uses pandas daily; about five hours a week.',
      chat: [kimiChatReply('From earlier: pandas daily, five hours a week. Right?')],
    })
    const chat = await startPlan(app, project.id)

    await turn(app, { chatId: chat.id, action: 'plan' })

    expect(seen.gist).toHaveLength(1)
    const input = JSON.stringify(seen.gist![0]!.messages)
    expect(input).toContain('I only get five hours a week.')
    expect(input).toContain('I use pandas at work every day.')
    expect(input.indexOf('five hours')).toBeLessThan(input.indexOf('pandas at work'))
    expect(input).not.toContain('TUTOR-ONLY')
    expect(systemPrompt(seen.chat![0]!)).toContain('Uses pandas daily; about five hours a week.')
  })
})

const BRIEF = {
  sources: [{ id: 'docs', title: 'Python docs: itertools', kind: 'docs', feasible: true }],
  versions: [{ name: 'python', version: '3.14' }],
  concepts: [{ tag: 'generators' }, { tag: 'dataframes' }, { tag: 'pipelines' }],
  edges: [
    { concept: 'dataframes', requires: 'generators', judgment: true },
    { concept: 'pipelines', requires: 'dataframes', judgment: true },
  ],
}

const DRAFT = {
  milestones: [
    {
      id: 'lazy',
      outcome: 'Stream data lazily with generators',
      concepts: ['generators'],
      steps: [
        { kind: 'practice', text: 'Chain generators to filter rows' },
        { kind: 'read', text: 'How itertools.groupby expects sorted input' },
      ],
    },
    { id: 'frames', outcome: 'Transform DataFrames in PySpark', concepts: ['dataframes'] },
    { id: 'pipe', outcome: 'Build a small batch pipeline', concepts: ['pipelines'] },
  ],
  suggestedNext: 'lazy',
  reason: 'You know pandas, so lazy evaluation comes first.',
}

const INTAKE = {
  summary: 'Aims at data engineering; a year of pandas at work; five hours a week.',
  goal: 'Move into data engineering with PySpark batch pipelines',
  remember: ['Used pandas at work for about a year', 'About five hours a week'],
}

async function answeredPlan(script: Script = {}) {
  const context = await pythonProject()
  const seen = scriptModel({
    intake: INTAKE,
    submit_brief: BRIEF,
    draft_graph: DRAFT,
    chat: [kimiChatReply('Three quick ones.'), kimiChatReply('Planning around pandas.')],
    ...script,
  })
  const chat = await startPlan(context.app, context.project.id)
  await turn(context.app, { chatId: chat.id, action: 'plan' })
  return { ...context, seen, chat }
}

describe('Drafting from the planning chat', () => {
  it('drafts a proposal after the answers, with a refined goal and things to remember', async () => {
    const { app, project, seen, chat } = await answeredPlan()

    const events = await turn(app, {
      chatId: chat.id,
      text: 'Data engineering. A year of pandas at work. Five hours a week.',
    })

    expect(events.map((event) => event.event)).toContain('path-proposed')
    expect(toolNames(seen.chat![1]!)).toEqual([])
    expect(JSON.stringify(seen.record_intake![0]!.messages)).toContain('A year of pandas at work')
    expect(JSON.stringify(seen.submit_brief![0]!.messages)).toContain(INTAKE.summary)
    const after = await readProject(app, project.id)
    expect(after.pathProposal).toMatchObject({ sourceChatId: chat.id, reason: DRAFT.reason })
    expect(after.directionPlan).toMatchObject({
      stage: 'proposed',
      proposalId: after.pathProposal.id,
      lessEvidence: false,
      refinedGoal: INTAKE.goal,
      remember: INTAKE.remember,
    })
    expect(after.directionPlan.error).toBeUndefined()
  })

  it('shows why a failed draft failed, and the chat stays a Project chat after the cap', async () => {
    const { app, project, seen, chat } = await answeredPlan({ submit_brief: 'fail' })

    for (let answer = 1; answer < 10; answer += 1) {
      const events = await turn(app, { chatId: chat.id, text: `Answer ${answer}` })
      expect(events.at(-1)?.event).toBe('done')
    }
    const failed = await readProject(app, project.id)
    expect(failed.directionPlan).toMatchObject({ stage: 'draft', error: expect.any(String) })
    const briefCalls = seen.submit_brief!.length
    expect(briefCalls).toBeGreaterThanOrEqual(9)
    expect(seen.chat).toHaveLength(10)

    await turn(app, { chatId: chat.id, text: 'What is a generator?' })

    expect(seen.submit_brief).toHaveLength(briefCalls)
    expect(toolNames(seen.chat![10]!)).toContain('ask_check_question')
    expect((await readProject(app, project.id)).directionPlan.stage).toBe('ended')
  })
})

describe('"Just plan it"', () => {
  it('drafts before the answers, without unconfirmed earlier-chat facts, and says it rests on less evidence', async () => {
    const { app, learning, project } = await pythonProject()
    const earlier = learning.createChat(project.id)
    learning.commitTurn(earlier.id, 'I want to learn Django.', {
      provider: 'kimi-coding',
      account: 'default',
      model: 'k3',
      text: 'Nice.',
    })
    const seen = scriptModel({
      gist: 'Wants Django.',
      submit_brief: BRIEF,
      draft_graph: DRAFT,
      chat: [kimiChatReply('Earlier you said Django. Still right?')],
    })
    const chat = await startPlan(app, project.id)
    await turn(app, { chatId: chat.id, action: 'plan' })

    const response = await send(app, `/projects/${project.id}/direction/draft`, { chatId: chat.id })

    expect(response.status).toBe(200)
    expect(seen.record_intake).toBeUndefined()
    expect(JSON.stringify(seen.submit_brief![0]!.messages)).not.toContain('Django')
    const after = (await response.json()) as Record<string, any>
    expect(after.pathProposal.sourceChatId).toBe(chat.id)
    expect(after.directionPlan).toMatchObject({ stage: 'proposed', lessEvidence: true })
  })

  it('reports a failed draft instead of posting nothing', async () => {
    const { app, project } = await pythonProject()
    scriptModel({ submit_brief: 'fail' })
    const chat = await startPlan(app, project.id)

    const response = await send(app, `/projects/${project.id}/direction/draft`, { chatId: chat.id })

    expect(response.status).toBe(502)
    expect(((await response.json()) as { error: string }).error).toContain('submit_brief')
    expect((await readProject(app, project.id)).directionPlan.error).toContain('submit_brief')
  })
})

describe('The proposal card', () => {
  async function proposed() {
    const context = await answeredPlan()
    await turn(context.app, { chatId: context.chat.id, text: 'Data engineering, pandas, 5h.' })
    const project = await readProject(context.app, context.project.id)
    return { ...context, proposalId: project.pathProposal.id as string }
  }

  it('sets the graph and saves only the chosen Stated entries, leaving the goal alone', async () => {
    const { app, learning, project, proposalId } = await proposed()

    const response = await send(app, `/projects/${project.id}/direction/accept`, {
      proposalId,
      remember: ['About five hours a week'],
    })

    expect(response.status).toBe(200)
    const after = (await response.json()) as Record<string, any>
    expect(after.graph.milestones.map((m: any) => m.outcome)).toEqual(
      DRAFT.milestones.map((m) => m.outcome),
    )
    expect(after.goal).toBe('learn python')
    const stated = learning.profile
      .activeEntries()
      .filter((entry) => entry.kind === 'stated')
      .map((entry) => entry.text)
    expect(stated).toEqual(['About five hours a week'])
  })

  it('refuses to remember something the card did not offer', async () => {
    const { app, project, proposalId } = await proposed()

    const response = await send(app, `/projects/${project.id}/direction/accept`, {
      proposalId,
      remember: ['Is a world-class Spark expert'],
    })

    expect(response.status).toBe(400)
    expect((await readProject(app, project.id)).graph).toBeUndefined()
  })

  it('uses the refined goal only when chosen, joining the goal history', async () => {
    const { app, project } = await proposed()

    const kept = await send(app, `/projects/${project.id}/direction/goal`, { decision: 'keep' })
    expect(kept.status).toBe(200)
    expect((await readProject(app, project.id)).goal).toBe('learn python')

    const used = await send(app, `/projects/${project.id}/direction/goal`, { decision: 'use' })
    const after = (await used.json()) as Record<string, any>
    expect(after.goal).toBe(INTAKE.goal)
    expect(after.goalHistory.at(-1).goal).toBe(INTAKE.goal)
    expect(after.directionPlan.goalDecision).toBe('use')
  })
})

describe('An ordinary chat', () => {
  it('lets the tutor point at setting a direction when the Project has none', async () => {
    const { app, learning, project } = await pythonProject()
    const seen = scriptModel({ chat: [kimiChatReply('Sure.')] })
    const chat = learning.createChat(project.id)

    await turn(app, { chatId: chat.id, text: 'Can you make me a plan?' })

    expect(systemPrompt(seen.chat![0]!)).toContain('Set a direction')
  })
})

describe('Suggesting a change to the card', () => {
  it('redrafts the waiting first direction from a change request in the same chat', async () => {
    const { app, project, chat } = await answeredPlan()
    await turn(app, { chatId: chat.id, text: 'Data engineering, pandas, 5h.' })
    const first = (await readProject(app, project.id)).pathProposal
    const ids = first.graph.milestones.map((m: any) => m.id as string)
    const seen = scriptModel({
      submit_brief: BRIEF,
      draft_graph: {
        milestones: [
          { id: ids[0], outcome: 'Stream data lazily with generators', concepts: ['generators'] },
          { id: ids[1], outcome: 'Transform DataFrames in PySpark', concepts: ['dataframes'] },
          { id: ids[2], outcome: 'Load one table into a warehouse', concepts: ['pipelines'] },
        ],
        newConcepts: [],
        suggestedNext: ids[0],
        reason: 'You asked for something smaller than a whole pipeline.',
      },
      chat: [
        toolReply('propose_path_update', {
          change: 'Make the pipeline milestone smaller',
          why: 'The learner wants a smaller last milestone.',
          milestoneIds: [ids[2]],
        }),
        kimiChatReply('I redrafted it without the pipeline.'),
      ],
    })

    const events = await turn(app, {
      chatId: chat.id,
      text: 'About the suggested direction: the pipeline is too big',
    })

    expect(events.map((event) => event.event)).toContain('path-proposed')
    expect(toolNames(seen.chat![0]!)).toContain('propose_path_update')
    const after = await readProject(app, project.id)
    expect(after.graph).toBeUndefined()
    expect(after.pathProposal).toMatchObject({
      sourceChatId: chat.id,
      reason: 'You asked for something smaller than a whole pipeline.',
    })
    expect(after.pathProposal.graph.milestones.map((m: any) => m.outcome)).toContain(
      'Load one table into a warehouse',
    )
  })
})
