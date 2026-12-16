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
