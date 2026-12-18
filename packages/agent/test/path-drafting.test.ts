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
