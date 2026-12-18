import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { sseResponse } from './chat/helpers'
import { harness } from './grounded-turns-harness'
import { collect, toolReply } from './kimi-turn-helpers'
import { CHAT_COMPLETIONS_URL, kimiChatReply } from './kimi/helpers'

afterEach(() => {
  vi.unstubAllGlobals()
})

type App = Awaited<ReturnType<typeof harness>>['app']

interface Script {
  submit_brief?: Record<string, unknown>
  draft_graph?: Record<string, unknown>
  detail_milestone?: Record<string, unknown>
  chat?: string[]
}

function scriptModel(script: Script): Record<string, Record<string, unknown>[]> {
  const seen: Record<string, Record<string, unknown>[]> = { chat: [] }
  let chatTurn = 0
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url !== CHAT_COMPLETIONS_URL) throw new Error(`unexpected fetch: ${url}`)
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      const tools = JSON.stringify(body.tools ?? [])
      if (tools.includes('propose_teaching_policy')) return sseResponse(kimiChatReply('{}'))
      for (const name of ['submit_brief', 'draft_graph', 'detail_milestone'] as const) {
        if (tools.includes(`"${name}"`)) {
          ;(seen[name] ??= []).push(body)
          const args = script[name]
          if (args === undefined) throw new Error(`unscripted ${name}`)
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

async function send(app: App, path: string, body?: unknown, method = 'POST'): Promise<Response> {
  return app.request(`http://127.0.0.1${path}`, {
    method,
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

const SPARK_BRIEF = {
  sources: [
    { id: 'guide', title: 'Spark SQL guide', kind: 'docs', feasible: true },
    { id: 'paper', title: 'Resilient Distributed Datasets', kind: 'paper', feasible: false },
  ],
  versions: [{ name: 'pyspark', version: '3.5' }],
  concepts: [
    { tag: 'dataframes', summary: 'Spark DataFrame API' },
    { tag: 'joins', summary: 'Joining DataFrames' },
    { tag: 'partitioning', summary: 'How data is split across executors' },
    { tag: 'lineage', summary: 'How RDD lineage recovers lost partitions' },
    { tag: 'pipelines', summary: 'End-to-end batch pipelines' },
  ],
  edges: [
    { concept: 'joins', requires: 'dataframes', source: 'guide' },
    { concept: 'partitioning', requires: 'dataframes', source: 'guide' },
    { concept: 'lineage', requires: 'partitioning', source: 'paper' },
    { concept: 'pipelines', requires: 'joins', judgment: true },
    { concept: 'pipelines', requires: 'partitioning', judgment: true },
  ],
}

const SPARK_DRAFT = {
  milestones: [
    {
      id: 'frames',
      outcome: 'Shape data with DataFrames',
      concepts: ['dataframes'],
      source: 'guide',
      steps: [
        { kind: 'practice', text: 'Filter and group a small DataFrame' },
        { kind: 'read', text: 'Read the DataFrame section of the guide' },
      ],
    },
    { id: 'joins', outcome: 'Join two DataFrames', concepts: ['joins'] },
    { id: 'parts', outcome: 'Choose a partitioning', concepts: ['partitioning'] },
    { id: 'rdd', outcome: 'Explain lineage recovery', concepts: ['lineage'], source: 'paper' },
    { id: 'pipe', outcome: 'Run a batch pipeline', concepts: ['pipelines'] },
  ],
  suggestedNext: 'frames',
  reason: 'You already write pandas, so DataFrames come first.',
}

async function sparkProject() {
  const context = await harness('kimi')
  const project = context.learning.createProject({
    title: 'PySpark',
    goal: 'Move into data engineering with PySpark',
    path: ['Install Spark'],
    nextStep: 'Install Spark',
  })
  return { ...context, project }
}

describe('Drafting a direction from a brief', () => {
  it('turns concept edges into milestone edges and posts a revision with its brief', async () => {
    const { app, project } = await sparkProject()
    const seen = scriptModel({ submit_brief: SPARK_BRIEF, draft_graph: SPARK_DRAFT })

    const response = await send(app, `/projects/${project.id}/direction/draft`, {})
    expect(response.status).toBe(200)

    const proposal = (await readProject(app, project.id)).pathProposal
    expect(proposal).toMatchObject({
      reason: SPARK_DRAFT.reason,
      briefId: expect.any(String),
      grounding: 'none',
    })
    const byOutcome = new Map<string, any>(
      proposal.graph.milestones.map((m: any) => [m.outcome, m]),
    )
    const id = (outcome: string) => byOutcome.get(outcome).id as string
    expect(byOutcome.get('Shape data with DataFrames').requires).toEqual([])
    expect(byOutcome.get('Join two DataFrames').requires).toEqual([
      id('Shape data with DataFrames'),
    ])
    expect(byOutcome.get('Explain lineage recovery').requires).toEqual([
      id('Choose a partitioning'),
    ])
    expect(new Set(byOutcome.get('Run a batch pipeline').requires)).toEqual(
      new Set([id('Join two DataFrames'), id('Choose a partitioning')]),
    )
    expect(byOutcome.get('Join two DataFrames').conceptTags).toEqual(['joins'])
    expect(proposal.graph.suggestedNext).toBe(id('Shape data with DataFrames'))
    expect(
      byOutcome.get('Shape data with DataFrames').steps.map((s: any) => [s.kind, s.conceptTags]),
    ).toEqual([
      ['practice', ['dataframes']],
      ['read', ['dataframes']],
    ])

    const draftCall = JSON.stringify(seen.draft_graph![0])
    expect(draftCall).toContain('lineage')
    expect(draftCall).toContain('pyspark')
  })

  it('rejects a draft whose milestones form a cycle and posts nothing', async () => {
    const { app, project } = await sparkProject()
    scriptModel({
      submit_brief: {
        ...SPARK_BRIEF,
        edges: [...SPARK_BRIEF.edges, { concept: 'dataframes', requires: 'pipelines' }],
      },
      draft_graph: SPARK_DRAFT,
    })

    const response = await send(app, `/projects/${project.id}/direction/draft`, {})
    expect(response.status).toBe(502)
    expect(((await response.json()) as { error: string }).error).toMatch(/cycle/u)
    expect((await readProject(app, project.id)).pathProposal).toBeUndefined()
  })
})

async function acceptedDirection(script: Script = {}) {
  const context = await sparkProject()
  const seen = scriptModel({ submit_brief: SPARK_BRIEF, draft_graph: SPARK_DRAFT, ...script })
  await send(context.app, `/projects/${context.project.id}/direction/draft`, {})
  const proposal = (await readProject(context.app, context.project.id)).pathProposal
  const accepted = await send(context.app, `/projects/${context.project.id}/path-proposal/accept`, {
    proposalId: proposal.id,
  })
  const project = (await accepted.json()) as Record<string, any>
  const idOf = (outcome: string): string =>
    project.graph.milestones.find((m: any) => m.outcome === outcome).id
  return { ...context, seen, graph: project.graph, idOf }
}

describe('Detailing the Suggested next', () => {
  it('drafts steps in the background after a pick and posts them as a revision', async () => {
    const { app, project, graph, idOf } = await acceptedDirection({
      detail_milestone: {
        steps: [
          { kind: 'practice', text: 'Join orders to customers', conceptTags: ['joins'] },
          { kind: 'build', text: 'Write a hash join over two lists' },
          { kind: 'build', text: 'Add a broadcast fallback for a small side' },
        ],
      },
    })
    const joins = idOf('Join two DataFrames')

    const picked = await send(
      app,
      `/projects/${project.id}/direction`,
      { ...graph, suggestedNext: joins },
      'PUT',
    )
    expect(picked.status).toBe(200)
    expect(await picked.json()).toMatchObject({ detailing: joins })

    await vi.waitFor(async () => {
      expect((await readProject(app, project.id)).pathProposal).toBeDefined()
    })
    const after = await readProject(app, project.id)
    expect(after.detailing).toBeUndefined()
    expect(after.grounding).toBe('none')
    expect(after.pathProposal.changes).toEqual([
      { kind: 'detailed', milestoneId: joins, outcome: 'Join two DataFrames' },
    ])
    const steps = after.pathProposal.graph.milestones.find((m: any) => m.id === joins).steps
    expect(steps.map((s: any) => [s.kind, s.stage, s.conceptTags])).toEqual([
      ['practice', undefined, ['joins']],
      ['build', 'Stage 1 of 2', ['joins']],
      ['build', 'Stage 2 of 2', ['joins']],
    ])
  })

  it('keeps a milestone resting on an infeasible source to Read and Design steps', async () => {
    const { app, project, graph, idOf, seen } = await acceptedDirection({
      detail_milestone: {
        steps: [
          { kind: 'practice', text: 'Recover a lost partition' },
          { kind: 'read', text: 'Read the lineage section' },
        ],
      },
    })
    const lineage = idOf('Explain lineage recovery')

    await send(
      app,
      `/projects/${project.id}/direction`,
      { ...graph, suggestedNext: lineage },
      'PUT',
    )
    await vi.waitFor(async () => {
      expect((await readProject(app, project.id)).detailing).toBeUndefined()
    })
    expect(JSON.stringify(seen.detail_milestone![0])).toContain('read and design steps only')
    expect((await readProject(app, project.id)).pathProposal).toBeUndefined()
  })

  it('shows a failed detailing on the Project and clears it on a retry', async () => {
    const { app, project, graph, idOf } = await acceptedDirection()
    const joins = idOf('Join two DataFrames')

    await send(app, `/projects/${project.id}/direction`, { ...graph, suggestedNext: joins }, 'PUT')
    await vi.waitFor(async () => {
      expect((await readProject(app, project.id)).detailingError).toMatchObject({
        milestoneId: joins,
        message: expect.any(String),
      })
    })
    expect((await readProject(app, project.id)).detailing).toBeUndefined()

    scriptModel({
      detail_milestone: {
        steps: [
          { kind: 'practice', text: 'Join two small DataFrames' },
          { kind: 'read', text: 'Read the join section' },
        ],
      },
    })
    const retried = await send(app, `/projects/${project.id}/direction/detail`)
    expect(await retried.json()).not.toHaveProperty('detailingError')
    await vi.waitFor(async () => {
      expect((await readProject(app, project.id)).pathProposal?.changes).toContainEqual(
        expect.objectContaining({ kind: 'detailed', milestoneId: joins }),
      )
    })
  })

  it('leaves a milestone that already has steps alone', async () => {
    const { app, project, graph } = await acceptedDirection()
    const moved = await send(app, `/projects/${project.id}/direction`, graph, 'PUT')
    expect(await moved.json()).not.toHaveProperty('detailing')
  })
})

describe('The tutor on a graph Project', () => {
  it('turns a change request into a drafted revision that reuses ids', async () => {
    const { app, learning, project, idOf } = await acceptedDirection()
    const ids = {
      frames: idOf('Shape data with DataFrames'),
      joins: idOf('Join two DataFrames'),
      parts: idOf('Choose a partitioning'),
      rdd: idOf('Explain lineage recovery'),
      pipe: idOf('Run a batch pipeline'),
    }
    const seen = scriptModel({
      draft_graph: {
        milestones: [
          { id: ids.frames, outcome: 'Shape data with DataFrames', concepts: ['dataframes'] },
          { id: ids.joins, outcome: 'Join two DataFrames', concepts: ['joins'] },
          { id: ids.parts, outcome: 'Choose a partitioning', concepts: ['partitioning'] },
          { id: ids.rdd, outcome: 'Explain lineage recovery', concepts: ['lineage'] },
          { id: 'new-stream', outcome: 'Window a stream', concepts: ['streaming'] },
          { id: ids.pipe, outcome: 'Run a batch pipeline', concepts: ['pipelines'] },
        ],
        newConcepts: [{ tag: 'streaming', requires: ['partitioning'] }],
        suggestedNext: ids.frames,
        reason: 'You said your team moves to streaming next quarter.',
      },
      chat: [
        toolReply('propose_path_update', {
          change: 'Add a streaming milestone after partitioning',
          why: 'The learner said their team moves to streaming next quarter.',
          milestoneIds: [ids.parts],
        }),
        kimiChatReply('I suggested adding streaming; have a look at the card.'),
      ],
    })
    const chat = learning.createChat(project.id)

    const events = await collect(app, chat.id, 'My team moves to Structured Streaming soon.')
    const proposed = events.find((event) => event.event === 'path-proposed')
    expect(proposed).toBeDefined()
    const { proposal } = JSON.parse(proposed!.data) as { proposal: Record<string, any> }
    expect(proposal.reason).toBe('You said your team moves to streaming next quarter.')
    expect(proposal.sourceChatId).toBe(chat.id)
    const kept = proposal.graph.milestones.filter((m: any) => m.outcome !== 'Window a stream')
    expect(kept.map((m: any) => m.id)).toEqual([
      ids.frames,
      ids.joins,
      ids.parts,
      ids.rdd,
      ids.pipe,
    ])
    const stream = proposal.graph.milestones.find((m: any) => m.outcome === 'Window a stream')
    expect(stream.id).not.toBe('new-stream')
    expect(stream.requires).toEqual([ids.parts])
    expect(proposal.changes).toEqual([
      { kind: 'added', milestoneId: stream.id, outcome: 'Window a stream' },
    ])
    expect(kept[0].steps).toHaveLength(2)

    const tool = JSON.stringify(seen.chat![0]!.tools)
    expect(tool).toContain('milestoneIds')
    expect(tool).not.toContain('"nextStep"')
    const draftPrompt = JSON.stringify(seen.draft_graph![0])
    expect(draftPrompt).toContain('Add a streaming milestone after partitioning')
    expect(draftPrompt).toContain(ids.parts)
  })

  it('starts detailing when the tutor applies a pick with set_suggested_next', async () => {
    const { app, learning, project, idOf } = await acceptedDirection()
    const joins = idOf('Join two DataFrames')
    scriptModel({
      detail_milestone: {
        steps: [
          { kind: 'practice', text: 'Join orders to customers' },
          { kind: 'design', text: 'Sketch when a broadcast join wins' },
        ],
      },
      chat: [toolReply('set_suggested_next', { id: joins }), kimiChatReply('Joins it is.')],
    })
    const chat = learning.createChat(project.id)

    await collect(app, chat.id, "Let's do joins next.")
    await vi.waitFor(async () => {
      expect((await readProject(app, project.id)).pathProposal).toBeDefined()
    })
    const after = await readProject(app, project.id)
    expect(after.graph.suggestedNext).toBe(joins)
    expect(after.pathProposal.changes).toEqual([
      { kind: 'detailed', milestoneId: joins, outcome: 'Join two DataFrames' },
    ])
  })
})
