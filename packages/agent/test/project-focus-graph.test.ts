import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import type { AnthropicCalls, MessagesRequest } from './chat/helpers'
import { assistantReply, mockAnthropicApi, sseResponse } from './chat/helpers'
import { seedSubmittedAttempt } from './focus-helpers'
import { readSse } from './sse'
import { Replay, scriptedProvider } from './teaching/adaptation'
import { teachingHarness } from './teaching/helpers'

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

function milestone(
  id: string,
  outcome: string,
  tags: string[],
  requires: string[] = [],
  extra: Record<string, unknown> = {},
) {
  return { id, outcome, conceptTags: tags, sources: [], requires, ...extra }
}

const SPARK_GRAPH = {
  milestones: [
    milestone('frames', 'DataFrames', ['dataframes', 'schemas'], [], {
      steps: [
        { kind: 'practice', text: 'Filter a frame', conceptTags: ['dataframes'] },
        { kind: 'read', text: 'Read the DataFrame guide', conceptTags: [] },
        { kind: 'design', text: 'Sketch a schema', conceptTags: ['schemas'] },
        {
          kind: 'build',
          text: 'Build a tiny loader',
          conceptTags: ['schemas'],
          stage: 'Stage 1 of 2',
        },
      ],
    }),
    milestone('joins', 'Joins', ['joins', 'shuffles'], ['frames']),
    milestone('partitions', 'Partitioning', ['partitioning'], ['frames']),
    milestone('pipeline', 'Pipeline', ['pipelines'], ['joins', 'partitions']),
  ],
  suggestedNext: 'frames',
}

async function graphProject(graph: unknown = SPARK_GRAPH, options: { chat?: boolean } = {}) {
  const context = await teachingHarness()
  cleanups.push(context.cleanup)
  const { app, learning } = context
  const project = learning.createProject({
    title: 'PySpark',
    goal: 'Move into data engineering with PySpark',
    path: [],
    nextStep: null,
  })
  const proposal = learning.proposePath(project.id, {
    graph: graph as never,
    reason: 'Drafted for the test.',
  })
  const accepted = await app.request(
    `http://127.0.0.1/projects/${project.id}/path-proposal/accept`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ proposalId: proposal.id }),
    },
  )
  expect(accepted.status).toBe(200)
  const chat = options.chat === false ? undefined : learning.createChat(project.id)
  return { app, learning, project, chat }
}

async function getProjectFocus(app: AgentApp, projectId: string) {
  const response = await app.request(`http://127.0.0.1/projects/${projectId}/focus`)
  expect(response.status).toBe(200)
  const body = (await response.json()) as {
    focus: Record<string, unknown> & {
      graph?: {
        suggestedNext: {
          id: string
          outcome: string
          conceptTags: string[]
          steps: { id: string; kind: string; text: string; state: string }[]
        }
        available: { id: string; outcome: string; conceptTags: string[]; status: string }[]
        milestones: { id: string; outcome: string; conceptTags: string[]; status: string }[]
      }
      claims: { text: string }[]
      nextStep: { kind: string; text: string } | null
      sinceLastTime?: string
      generatedAt: number | null
    }
  }
  return body.focus
}

function userTextOf(request: MessagesRequest): string {
  const messages = request.body.messages
  if (!Array.isArray(messages)) return ''
  const last = messages.at(-1) as { content?: unknown } | undefined
  if (typeof last?.content === 'string') return last.content
  if (!Array.isArray(last?.content)) return ''
  return last.content
    .map((block: unknown) =>
      block && typeof block === 'object' && 'text' in block ? String(block.text) : '',
    )
    .join('')
}

function modelEvidence(calls: AnthropicCalls): Record<string, unknown> {
  const request = calls.messages.at(-1)
  if (request === undefined) throw new Error('missing model call')
  const text = userTextOf(request)
  const start = text.indexOf('{')
  if (start === -1) throw new Error(`missing evidence JSON in: ${text}`)
  return JSON.parse(text.slice(start)) as Record<string, unknown>
}

async function refreshProjectFocus(app: AgentApp, projectId: string, payload: unknown) {
  const calls = mockAnthropicApi({
    messages: () => sseResponse(assistantReply(JSON.stringify(payload))),
  })
  const response = await app.request(`http://127.0.0.1/projects/${projectId}/focus/refresh`, {
    method: 'POST',
  })
  expect(response.status).toBe(200)
  if (response.body === null) throw new Error('missing focus refresh body')
  let error: string | undefined
  for await (const event of readSse(response.body)) {
    if (event.event === 'error') {
      error = event.data
      break
    }
    if (event.event === 'done') break
  }
  return { calls, error }
}

async function mark(app: AgentApp, projectId: string, action: 'mark' | 'unmark', body: unknown) {
  return app.request(`http://127.0.0.1/projects/${projectId}/path-marks/${action}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

async function replayAttempt(input: {
  app: AgentApp
  chatId: string
  tags: string[]
  outcome: 'solved' | 'partial' | 'not_yet'
}) {
  const provider = scriptedProvider()
  const replay = new Replay(input.app, provider, input.chatId)
  await replay.attempt({ tags: input.tags, outcome: input.outcome })
}

describe('Project Focus graph payload', () => {
  it('carries the goal, Suggested next steps and state, Available milestones and every milestone tag', async () => {
    const { app, project, chat } = await graphProject()
    expect(chat).toBeDefined()
    const initial = await getProjectFocus(app, project.id)
    expect(initial.goal).toBe('Move into data engineering with PySpark')
    expect(initial.graph).toBeDefined()
    expect(initial.graph!.suggestedNext).toMatchObject({
      outcome: 'DataFrames',
      conceptTags: ['dataframes', 'schemas'],
    })
    expect(initial.graph!.suggestedNext.steps).toHaveLength(4)
    expect(initial.graph!.suggestedNext.steps.map((s) => s.kind)).toEqual([
      'practice',
      'read',
      'design',
      'build',
    ])
    expect(initial.graph!.suggestedNext.steps.every((s) => s.state === 'not-started')).toBe(true)
    expect(initial.graph!.available).toEqual([])
    expect(
      initial.graph!.milestones.map((m) => ({ outcome: m.outcome, conceptTags: m.conceptTags })),
    ).toEqual([
      { outcome: 'DataFrames', conceptTags: ['dataframes', 'schemas'] },
      { outcome: 'Joins', conceptTags: ['joins', 'shuffles'] },
      { outcome: 'Partitioning', conceptTags: ['partitioning'] },
      { outcome: 'Pipeline', conceptTags: ['pipelines'] },
    ])

    const frames = initial.graph!.milestones.find((m) => m.outcome === 'DataFrames')!
    const moved = await mark(app, project.id, 'mark', {
      targetKind: 'milestone',
      targetId: frames.id,
    })
    expect(moved.status).toBe(200)
    const afterMark = await getProjectFocus(app, project.id)
    expect(
      afterMark.graph!.available.map((m) => ({
        outcome: m.outcome,
        conceptTags: m.conceptTags,
        status: m.status,
      })),
    ).toEqual([
      { outcome: 'Joins', conceptTags: ['joins', 'shuffles'], status: 'available' },
      { outcome: 'Partitioning', conceptTags: ['partitioning'], status: 'available' },
    ])
  })

  it('sends the frontier and milestone tags to the recap model', async () => {
    const { app, project } = await graphProject()
    const { calls, error } = await refreshProjectFocus(app, project.id, {
      claims: [],
      nextStep: null,
    })
    expect(error).toBeUndefined()
    const evidence = modelEvidence(calls) as {
      goal: string
      graph: {
        suggestedNext: { outcome: string; conceptTags: string[]; steps: unknown[] }
        available: unknown[]
        milestones: { outcome: string; conceptTags: string[] }[]
      }
    }
    expect(evidence.goal).toBe('Move into data engineering with PySpark')
    expect(evidence.graph.suggestedNext).toMatchObject({
      outcome: 'DataFrames',
      conceptTags: ['dataframes', 'schemas'],
    })
    expect(evidence.graph.suggestedNext.steps).toHaveLength(4)
    expect(evidence.graph.milestones.map((m) => m.conceptTags)).toEqual([
      ['dataframes', 'schemas'],
      ['joins', 'shuffles'],
      ['partitioning'],
      ['pipelines'],
    ])
  })
})

describe('Project Focus graph claims', () => {
  it('strips a claim that states a milestone is Shown and keeps tag-related claims', async () => {
    const { app, learning, project, chat } = await graphProject()
    const attemptId = seedSubmittedAttempt({
      learning,
      chatId: chat!.id,
      problemId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      statement: 'Filter rows by department',
      response: 'df.filter(df.department == "eng")',
    })
    const { error } = await refreshProjectFocus(app, project.id, {
      claims: [
        {
          text: 'DataFrames is Shown after two solves.',
          attemptIds: [attemptId],
          work: 'independent',
          role: 'progress',
        },
        {
          text: 'You have shown the dataframes and schemas tags.',
          attemptIds: [attemptId],
          work: 'independent',
          role: 'progress',
        },
        {
          text: 'Filtering dataframes independently is underway.',
          attemptIds: [attemptId],
          work: 'independent',
          role: 'progress',
        },
      ],
      nextStep: { kind: 'fresh-problem', text: 'Try another frame filter.' },
    })
    expect(error).toBeUndefined()
    const focus = await getProjectFocus(app, project.id)
    expect(focus.claims.map((claim) => claim.text)).toEqual([
      'Filtering dataframes independently is underway.',
    ])
  })

  it('rejects a next step that states a milestone is Shown', async () => {
    const { app, learning, project, chat } = await graphProject()
    const attemptId = seedSubmittedAttempt({
      learning,
      chatId: chat!.id,
      problemId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      statement: 'Filter rows by department',
      response: 'df.filter(df.department == "eng")',
    })
    const { error } = await refreshProjectFocus(app, project.id, {
      claims: [
        {
          text: 'Filtering dataframes independently is underway.',
          attemptIds: [attemptId],
          work: 'independent',
          role: 'progress',
        },
      ],
      nextStep: { kind: 'fresh-problem', text: 'DataFrames is Shown, move on to joins.' },
    })
    expect(error).toBeDefined()
    const focus = await getProjectFocus(app, project.id)
    expect(focus.claims).toEqual([])
  })
})

describe('Project Focus graph next step', () => {
  it('prefers the next unfinished step of the Suggested next when it matches the required kind', async () => {
    const { app, learning, project, chat } = await graphProject()
    seedSubmittedAttempt({
      learning,
      chatId: chat!.id,
      problemId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      statement: 'Filter rows by department',
      response: 'df.filter(df.department == "eng")',
    })
    const { error } = await refreshProjectFocus(app, project.id, {
      claims: [],
      nextStep: { kind: 'fresh-problem', text: 'Model picked a generic problem.' },
    })
    expect(error).toBeUndefined()
    const focus = await getProjectFocus(app, project.id)
    expect(focus.nextStep).toMatchObject({ kind: 'fresh-problem', text: 'Filter a frame' })
  })

  it('keeps the model next step when the unfinished step does not match the required kind', async () => {
    const graph = {
      ...SPARK_GRAPH,
      milestones: [
        milestone('frames', 'DataFrames', ['dataframes'], [], {
          steps: [
            { kind: 'practice', text: 'Filter a frame', conceptTags: ['dataframes'] },
            { kind: 'read', text: 'Read the DataFrame guide', conceptTags: [] },
          ],
        }),
        ...SPARK_GRAPH.milestones.slice(1),
      ],
    }
    const { app, project, chat } = await graphProject(graph)
    await replayAttempt({
      app,
      chatId: chat!.id,
      tags: ['dataframes'],
      outcome: 'solved',
    })
    const { error } = await refreshProjectFocus(app, project.id, {
      claims: [],
      nextStep: { kind: 'fresh-problem', text: 'Model picked a generic problem.' },
    })
    expect(error).toBeUndefined()
    const focus = await getProjectFocus(app, project.id)
    expect(focus.nextStep).toMatchObject({
      kind: 'fresh-problem',
      text: 'Model picked a generic problem.',
    })
  })
})

describe('Project Focus Since last time', () => {
  it('reports milestones that became Shown and lapsed, written by Moko', async () => {
    const { app, project, chat } = await graphProject()
    const initialRefresh = await refreshProjectFocus(app, project.id, {
      claims: [],
      nextStep: null,
    })
    expect(initialRefresh.error).toBeUndefined()
    const initial = await getProjectFocus(app, project.id)
    expect(initial.sinceLastTime).toBeUndefined()

    await replayAttempt({
      app,
      chatId: chat!.id,
      tags: ['dataframes', 'schemas'],
      outcome: 'solved',
    })
    await replayAttempt({
      app,
      chatId: chat!.id,
      tags: ['dataframes', 'schemas'],
      outcome: 'solved',
    })
    const shown = await getProjectFocus(app, project.id)
    expect(shown.sinceLastTime).toContain('DataFrames became Shown')
    expect(shown.claims).toEqual([])

    const secondRefresh = await refreshProjectFocus(app, project.id, {
      claims: [],
      nextStep: { kind: 'fresh-problem', text: 'Try a join.' },
    })
    expect(secondRefresh.error).toBeUndefined()
    const afterRefresh = await getProjectFocus(app, project.id)
    expect(afterRefresh.sinceLastTime).toContain('DataFrames became Shown')

    await replayAttempt({
      app,
      chatId: chat!.id,
      tags: ['dataframes', 'schemas'],
      outcome: 'partial',
    })
    const lapsed = await getProjectFocus(app, project.id)
    expect(lapsed.sinceLastTime).toContain('DataFrames lapsed')
    expect(lapsed.sinceLastTime).toMatch(/partial/i)
  })
})

describe('Flat-path Project Focus', () => {
  it('stays unchanged: no graph payload, no Since last time line and shown wording allowed', async () => {
    const { app, learning } = await graphProject(SPARK_GRAPH, { chat: false })
    const flat = learning.createProject({
      title: 'Flat',
      goal: 'Diagnose stale reads',
      path: ['quorum'],
      nextStep: 'Try a two-replica sketch',
    })
    const chat = learning.createChat(flat.id)
    const attemptId = seedSubmittedAttempt({
      learning,
      chatId: chat.id,
      problemId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      statement: 'Explain quorum reads',
      response: 'Majority of replicas',
    })
    const { error } = await refreshProjectFocus(app, flat.id, {
      claims: [
        {
          text: 'Your explanation has shown how quorum reads work.',
          attemptIds: [attemptId],
          work: 'independent',
          role: 'progress',
        },
      ],
      nextStep: { kind: 'fresh-problem', text: 'Try a two-replica write.' },
    })
    expect(error).toBeUndefined()
    const focus = await getProjectFocus(app, flat.id)
    expect(focus).not.toHaveProperty('graph')
    expect(focus).not.toHaveProperty('sinceLastTime')
    expect(focus.claims).toEqual([
      {
        text: 'Your explanation has shown how quorum reads work.',
        attemptIds: [attemptId],
        work: 'independent',
        role: 'progress',
      },
    ])
  })
})
