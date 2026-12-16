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
