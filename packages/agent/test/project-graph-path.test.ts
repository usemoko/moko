import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { harness } from './grounded-turns-harness'

afterEach(() => {
  vi.unstubAllGlobals()
})

type App = Awaited<ReturnType<typeof harness>>['app']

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

function milestone(id: string, outcome: string, requires: string[] = [], extra = {}) {
  return { id, outcome, conceptTags: [outcome.toLowerCase()], sources: [], requires, ...extra }
}

const SPARK_GRAPH = {
  milestones: [
    milestone('frames', 'DataFrames'),
    milestone('joins', 'Joins', ['frames']),
    milestone('partitions', 'Partitioning', ['frames']),
    milestone('pipeline', 'Pipeline', ['joins', 'partitions']),
  ],
  suggestedNext: 'frames',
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

describe('Graph path revisions', () => {
  it('accepts a first graph and keeps the flat path in history', async () => {
    const { app, learning, project } = await sparkProject()
    const proposal = learning.proposePath(project.id, {
      graph: SPARK_GRAPH,
      reason: 'You already write pandas daily.',
    })

    const pending = await readProject(app, project.id)
    expect(pending.graph).toBeUndefined()
    expect(pending.pathProposal).toMatchObject({ id: proposal.id, reason: expect.any(String) })
    const ids = pending.pathProposal.graph.milestones.map((m: { id: string }) => m.id)
    expect(new Set(ids).size).toBe(4)
    expect(pending.pathProposal.changes.map((c: { kind: string }) => c.kind)).toEqual([
      'added',
      'added',
      'added',
      'added',
    ])

    const accepted = await send(app, `/projects/${project.id}/path-proposal/accept`, {
      proposalId: proposal.id,
    })
    expect(accepted.status).toBe(200)
    const body = (await accepted.json()) as Record<string, any>
    expect(body.graph.milestones.map((m: { outcome: string }) => m.outcome)).toEqual([
      'DataFrames',
      'Joins',
      'Partitioning',
      'Pipeline',
    ])
    const byOutcome = new Map(body.graph.milestones.map((m: any) => [m.outcome, m.id]))
    expect(body.graph.suggestedNext).toBe(byOutcome.get('DataFrames'))
    const pipeline = body.graph.milestones.find((m: any) => m.outcome === 'Pipeline')
    expect(pipeline.requires).toEqual([byOutcome.get('Joins'), byOutcome.get('Partitioning')])

    const history = (await (
      await app.request(`http://127.0.0.1/projects/${project.id}/path-history`)
    ).json()) as { history: Record<string, any>[] }
    expect(history.history).toMatchObject([
      { shape: 'steps', path: ['Install Spark'], nextStep: 'Install Spark', source: 'learner' },
      { shape: 'graph', source: 'tutor' },
    ])
  })
})

describe('Briefs behind a graph', () => {
  it('carries the brief reference from the proposal into history', async () => {
    const { app, learning, project } = await sparkProject()
    const briefId = learning.recordPathBrief(project.id, 'registry', { concepts: ['dataframes'] })
    const proposal = learning.proposePath(project.id, {
      graph: SPARK_GRAPH,
      reason: 'Checked against PyPI.',
      briefId,
    })
    expect((await readProject(app, project.id)).pathProposal).toMatchObject({ briefId })

    await send(app, `/projects/${project.id}/path-proposal/accept`, { proposalId: proposal.id })
    const history = (await (
      await app.request(`http://127.0.0.1/projects/${project.id}/path-history`)
    ).json()) as { history: Record<string, any>[] }
    expect(history.history[0]).not.toHaveProperty('briefId')
    expect(history.history[1]).toMatchObject({ shape: 'graph', briefId })
  })
})

describe('Graph validation', () => {
  const step = (text: string) => ({ kind: 'practice', text, conceptTags: [] })
  const replaceFirst = (first: unknown) => ({
    ...SPARK_GRAPH,
    milestones: [first, ...SPARK_GRAPH.milestones.slice(1)],
  })
  const invalid: [string, unknown][] = [
    [
      'duplicate ids',
      { ...SPARK_GRAPH, milestones: [...SPARK_GRAPH.milestones, milestone('joins', 'Again')] },
    ],
    [
      'unknown requires',
      {
        ...SPARK_GRAPH,
        milestones: [...SPARK_GRAPH.milestones, milestone('streams', 'Streams', ['kafka'])],
      },
    ],
    ['a cycle', replaceFirst(milestone('frames', 'DataFrames', ['pipeline']))],
    ['fewer than 3 milestones', { ...SPARK_GRAPH, milestones: SPARK_GRAPH.milestones.slice(0, 2) }],
    [
      'more than 12 milestones',
      {
        milestones: Array.from({ length: 13 }, (_, i) => milestone(`m${i}`, `Milestone ${i}`)),
        suggestedNext: 'm0',
      },
    ],
    [
      'more than 4 requires',
      {
        milestones: [
          ...Array.from({ length: 5 }, (_, i) => milestone(`m${i}`, `Milestone ${i}`)),
          milestone('end', 'End', ['m0', 'm1', 'm2', 'm3', 'm4']),
        ],
        suggestedNext: 'm0',
      },
    ],
    ['no concept tags', replaceFirst({ ...milestone('frames', 'DataFrames'), conceptTags: [] })],
    [
      'more than 3 concept tags',
      replaceFirst({ ...milestone('frames', 'DataFrames'), conceptTags: ['a', 'b', 'c', 'd'] }),
    ],
    [
      'a single detailed step',
      replaceFirst(milestone('frames', 'DataFrames', [], { steps: [step('Load a CSV')] })),
    ],
    ['a missing suggestedNext', { ...SPARK_GRAPH, suggestedNext: 'streams' }],
  ]

  const EXPECTED: Record<string, RegExp> = {
    'duplicate ids': /duplicate milestone id joins/,
    'unknown requires': /requires unknown milestone kafka/,
    'a cycle': /cycle/,
    'fewer than 3 milestones': /milestones must be at least length 3/,
    'more than 12 milestones': /milestones must be at most length 12/,
    'more than 4 requires': /requires must be at most length 4/,
    'no concept tags': /conceptTags must be non-empty/,
    'more than 3 concept tags': /conceptTags must be at most length 3/,
    'a single detailed step': /steps must be at least length 2/,
    'a missing suggestedNext': /suggestedNext streams is not a milestone/,
  }

  it.each(invalid)('rejects a graph with %s', async (label, graph) => {
    const { app, learning, project } = await sparkProject()
    expect(() =>
      learning.proposePath(project.id, { graph: graph as typeof SPARK_GRAPH, reason: 'Try it.' }),
    ).toThrow(EXPECTED[label])
    expect((await readProject(app, project.id)).pathProposal).toBeUndefined()
  })

  it('accepts detailed steps on the Suggested next', async () => {
    const { app, learning, project } = await sparkProject()
    const read = { kind: 'read', text: 'Read the docs', conceptTags: [] }
    learning.proposePath(project.id, {
      graph: replaceFirst(
        milestone('frames', 'DataFrames', [], { steps: [step('Load a CSV'), read] }),
      ) as typeof SPARK_GRAPH,
      reason: 'Start with frames.',
    })
    const steps = (await readProject(app, project.id)).pathProposal.graph.milestones[0].steps
    expect(steps.map((s: { kind: string }) => s.kind)).toEqual(['practice', 'read'])
    expect(new Set(steps.map((s: { id: string }) => s.id)).size).toBe(2)
  })
})

async function projectWithDirection() {
  const context = await sparkProject()
  const proposal = context.learning.proposePath(context.project.id, {
    graph: SPARK_GRAPH,
    reason: 'First direction.',
  })
  context.learning.decidePathProposal(context.project.id, proposal.id, 'accept')
  const graph = context.learning.readProject(context.project.id)!.graph!
  const id = (outcome: string) => graph.milestones.find((m) => m.outcome === outcome)!.id
  return { ...context, graph, id }
}

describe('Graph revisions on a Project with a direction', () => {
  it('reuses ids for kept milestones and reports each kind of change', async () => {
    const { app, learning, project, graph, id } = await projectWithDirection()
    const keep = (outcome: string) => graph.milestones.find((m) => m.outcome === outcome)!
    const step = (text: string) => ({ kind: 'practice' as const, text, conceptTags: [] })

    learning.proposePath(project.id, {
      graph: {
        milestones: [
          { ...keep('DataFrames'), steps: [step('Load a CSV'), step('Filter rows')] },
          { ...keep('Joins'), outcome: 'Join two tables' },
          { ...keep('Partitioning'), requires: [] },
          milestone('streaming', 'Streaming', [id('DataFrames')]),
        ],
        suggestedNext: id('DataFrames'),
      },
      reason: 'Pipelines can wait; streaming is what your team uses.',
    })

    const proposal = (await readProject(app, project.id)).pathProposal
    const streaming = proposal.graph.milestones.find((m: any) => m.outcome === 'Streaming')
    expect(streaming.id).not.toBe('streaming')
    expect(proposal.changes).toEqual([
      { kind: 'detailed', milestoneId: id('DataFrames'), outcome: 'DataFrames' },
      { kind: 'renamed', milestoneId: id('Joins'), outcome: 'Join two tables' },
      { kind: 'rewired', milestoneId: id('Partitioning'), outcome: 'Partitioning' },
      { kind: 'added', milestoneId: streaming.id, outcome: 'Streaming' },
      { kind: 'dropped', milestoneId: id('Pipeline'), outcome: 'Pipeline' },
    ])
  })

  it('keeps one pending revision: a newer one supersedes the older', async () => {
    const { app, learning, project, graph } = await projectWithDirection()
    const first = learning.proposePath(project.id, { graph, reason: 'First idea.' })
    const second = learning.proposePath(project.id, { graph, reason: 'Better idea.' })

    expect((await readProject(app, project.id)).pathProposal).toMatchObject({ id: second.id })
    const stale = await send(app, `/projects/${project.id}/path-proposal/accept`, {
      proposalId: first.id,
    })
    expect(stale.status).toBe(409)
  })

  it('drops the pending revision when the learner removes a milestone', async () => {
    const { app, learning, project, graph, id } = await projectWithDirection()
    const pending = learning.proposePath(project.id, { graph, reason: 'Waiting.' })

    const removed = await send(
      app,
      `/projects/${project.id}/milestones/${id('Joins')}`,
      undefined,
      'DELETE',
    )
    expect(removed.status).toBe(200)
    expect(((await removed.json()) as Record<string, unknown>).pathProposal).toBeUndefined()
    const stale = await send(app, `/projects/${project.id}/path-proposal/accept`, {
      proposalId: pending.id,
    })
    expect(stale.status).toBe(409)
  })

  it('passes a removed milestone’s prerequisites to its dependents', async () => {
    const { app, project, id } = await projectWithDirection()

    const response = await send(
      app,
      `/projects/${project.id}/milestones/${id('Joins')}`,
      undefined,
      'DELETE',
    )
    const body = (await response.json()) as Record<string, any>
    const outcomes = body.graph.milestones.map((m: any) => [m.outcome, m.requires])
    expect(outcomes).toEqual([
      ['DataFrames', []],
      ['Partitioning', [id('DataFrames')]],
      ['Pipeline', [id('Partitioning')]],
    ])
  })

  it('keeps an inherited prerequisite the dependent does not already reach', async () => {
    const { app, learning, project } = await sparkProject()
    const proposal = learning.proposePath(project.id, {
      graph: {
        milestones: [
          milestone('frames', 'DataFrames'),
          milestone('sql', 'Spark SQL'),
          milestone('joins', 'Joins', ['frames', 'sql']),
          milestone('pipeline', 'Pipeline', ['joins']),
        ],
        suggestedNext: 'frames',
      },
      reason: 'Two roots.',
    })
    const accepted = learning.decidePathProposal(project.id, proposal.id, 'accept')
    const graph = (accepted as { graph: typeof SPARK_GRAPH }).graph
    const id = (outcome: string) => graph.milestones.find((m) => m.outcome === outcome)!.id

    const response = await send(
      app,
      `/projects/${project.id}/milestones/${id('Joins')}`,
      undefined,
      'DELETE',
    )
    const body = (await response.json()) as Record<string, any>
    const pipeline = body.graph.milestones.find((m: any) => m.outcome === 'Pipeline')
    expect(pipeline.requires).toEqual([id('DataFrames'), id('Spark SQL')])
  })

  it('refuses to remove the Suggested next or drop below three milestones', async () => {
    const { app, project, id } = await projectWithDirection()
    const remove = (outcome: string) =>
      send(app, `/projects/${project.id}/milestones/${id(outcome)}`, undefined, 'DELETE')

    expect((await remove('DataFrames')).status).toBe(409)
    expect((await remove('Joins')).status).toBe(200)
    expect((await remove('Partitioning')).status).toBe(409)
  })

  it('records a learner removal in history', async () => {
    const { app, project, id } = await projectWithDirection()
    await send(app, `/projects/${project.id}/milestones/${id('Joins')}`, undefined, 'DELETE')

    const history = (await (
      await app.request(`http://127.0.0.1/projects/${project.id}/path-history`)
    ).json()) as { history: Record<string, any>[] }
    expect(history.history.map((entry) => [entry.shape, entry.source])).toEqual([
      ['steps', 'learner'],
      ['graph', 'tutor'],
      ['graph', 'learner'],
    ])
    expect(history.history[2]!.graph.milestones).toHaveLength(3)
  })
})

describe('Use a simple path instead', () => {
  it('restores the last flat path and records the switch in history', async () => {
    const { app, learning, project, graph } = await projectWithDirection()
    learning.proposePath(project.id, { graph, reason: 'Waiting.' })

    const response = await send(app, `/projects/${project.id}/path/simple`, {})
    expect(response.status).toBe(200)
    const body = (await response.json()) as Record<string, unknown>
    expect(body).toMatchObject({ path: ['Install Spark'], nextStep: 'Install Spark' })
    expect(body.graph).toBeUndefined()
    expect(body.pathProposal).toBeUndefined()

    const history = (await (
      await app.request(`http://127.0.0.1/projects/${project.id}/path-history`)
    ).json()) as { history: Record<string, any>[] }
    expect(history.history.at(-1)).toMatchObject({
      shape: 'steps',
      path: ['Install Spark'],
      source: 'learner',
    })
  })

  it('takes a flat path the learner writes', async () => {
    const { app, project } = await projectWithDirection()

    const response = await send(app, `/projects/${project.id}/path/simple`, {
      path: ['Read a Parquet file'],
      nextStep: null,
    })
    expect(await response.json()).toMatchObject({ path: ['Read a Parquet file'], nextStep: null })
  })
})

describe('Projects without a graph', () => {
  it('keep the flat path through edits, with no graph on the payload', async () => {
    const { app, project } = await sparkProject()

    const response = await send(
      app,
      `/projects/${project.id}`,
      { title: 'PySpark', goal: project.goal, path: ['Write a job'], nextStep: null },
      'PATCH',
    )
    const body = (await response.json()) as Record<string, unknown>
    expect(body).toMatchObject({ path: ['Write a job'], nextStep: null })
    expect(body).not.toHaveProperty('graph')
  })

  it('cannot have milestones removed', async () => {
    const { app, project } = await sparkProject()
    const response = await send(app, `/projects/${project.id}/milestones/m-1`, undefined, 'DELETE')
    expect(response.status).toBe(404)
  })
})

describe('Editing a Project with a direction', () => {
  it('keeps the graph when the learner edits the title or goal', async () => {
    const { app, project, graph } = await projectWithDirection()

    const response = await send(
      app,
      `/projects/${project.id}`,
      { title: 'Spark', goal: 'Ship a Spark pipeline', path: [], nextStep: null },
      'PATCH',
    )
    expect(await response.json()).toMatchObject({ title: 'Spark', graph })
  })

  it('takes only light edits directly: the Suggested next, and renaming, removing or reordering steps', async () => {
    const { app, learning, project, id } = await projectWithDirection()
    const steps = ['Load a CSV', 'Filter rows', 'Sort rows'].map((text) => ({
      kind: 'practice' as const,
      text,
      conceptTags: ['dataframes'],
    }))
    const detailed = learning.proposePath(project.id, {
      graph: {
        ...SPARK_GRAPH,
        milestones: SPARK_GRAPH.milestones.map((m) =>
          m.id === 'frames'
            ? { ...m, id: id('DataFrames'), steps }
            : {
                ...m,
                id: id(m.outcome),
                requires: m.requires.map((r) =>
                  id(SPARK_GRAPH.milestones.find((x) => x.id === r)!.outcome),
                ),
              },
        ),
        suggestedNext: id('DataFrames'),
      },
      reason: 'Steps.',
    })
    learning.decidePathProposal(project.id, detailed.id, 'accept')
    const graph = learning.readProject(project.id)!.graph!
    const [frames, ...rest] = graph.milestones
    const [load, filter, sort] = frames!.steps!
    const put = (body: unknown) => send(app, `/projects/${project.id}/direction`, body, 'PUT')

    const light = await put({
      milestones: [{ ...frames, steps: [sort, { ...load!, text: 'Read a CSV file' }] }, ...rest],
      suggestedNext: id('Joins'),
    })
    expect(light.status).toBe(200)
    const after = (await light.json()) as Record<string, any>
    expect(after.graph.suggestedNext).toBe(id('Joins'))
    expect(after.graph.milestones[0].steps.map((s: { text: string }) => s.text)).toEqual([
      'Sort rows',
      'Read a CSV file',
    ])

    const current = learning.readProject(project.id)!.graph!
    const structural = [
      {
        ...current,
        milestones: current.milestones.map((m, i) =>
          i === 1 ? { ...m, outcome: 'Join tables' } : m,
        ),
      },
      {
        ...current,
        milestones: current.milestones.map((m, i) =>
          i === 3 ? { ...m, requires: [m.requires[0]!] } : m,
        ),
      },
      { ...current, milestones: current.milestones.slice(0, 3) },
      {
        ...current,
        milestones: current.milestones.map((m, i) =>
          i === 0 ? { ...m, steps: [...m.steps!, { ...filter!, id: 'new-step' }] } : m,
        ),
      },
      {
        ...current,
        milestones: current.milestones.map((m, i) =>
          i === 0 ? { ...m, steps: m.steps!.map((s) => ({ ...s, kind: 'read' })) } : m,
        ),
      },
    ]
    for (const body of structural) {
      const refused = await put(body)
      expect(refused.status).toBe(409)
    }
    expect(learning.readProject(project.id)!.graph).toEqual(current)
  })
})
