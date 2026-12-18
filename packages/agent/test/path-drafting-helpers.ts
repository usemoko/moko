import { vi } from 'vite-plus/test'

import { setWebSourceNetworkForTests } from '../src/routes/web-source'
import { sseResponse } from './chat/helpers'
import { harness } from './grounded-turns-harness'
import { toolReply } from './kimi-turn-helpers'
import { CHAT_COMPLETIONS_URL, kimiChatReply } from './kimi/helpers'

type App = Awaited<ReturnType<typeof harness>>['app']

interface Script {
  research?: string[]
  submit_brief?: Record<string, unknown>
  draft_graph?: Record<string, unknown>
  detail_milestone?: Record<string, unknown>
  detail?: string[]
  chat?: string[]
  web?: Record<string, () => Response>
}

function htmlPage(title: string, body = '<p>Some text worth reading about it.</p>'): Response {
  return new Response(
    `<!doctype html><html><head><title>${title}</title></head><body><main>${body}</main></body></html>`,
    { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } },
  )
}

const SPARK_WEB: Record<string, () => Response> = {
  'https://spark.apache.org/docs/latest/sql-programming-guide.html': () =>
    htmlPage('Spark SQL Guide'),
  'https://www.usenix.org/system/files/conference/nsdi12/nsdi12-final138.pdf': () =>
    new Response('%PDF-1.4', { status: 200, headers: { 'content-type': 'application/pdf' } }),
}

function scriptModel(script: Script): Record<string, Record<string, unknown>[]> {
  const seen: Record<string, Record<string, unknown>[]> = { chat: [], web: [] }
  const web = { ...SPARK_WEB, ...script.web }
  let chatTurn = 0
  let researchTurn = 0
  let detailTurn = 0
  setWebSourceNetworkForTests({
    resolve: async () => [{ address: '93.184.216.34', family: 4 }],
    transport: async (target, { signal }) =>
      fetch(target.href, { credentials: 'omit', redirect: 'manual', signal }),
  })
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url !== CHAT_COMPLETIONS_URL) {
        seen.web!.push({ url })
        const page = web[url]
        if (page === undefined) throw new TypeError(`fetch failed: ${url}`)
        return page()
      }
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      const tools = JSON.stringify(body.tools ?? [])
      if (tools.includes('propose_teaching_policy')) return sseResponse(kimiChatReply('{}'))
      for (const name of ['submit_brief', 'draft_graph', 'detail_milestone'] as const) {
        if (tools.includes(`"${name}"`)) {
          ;(seen[name] ??= []).push(body)
          if (name === 'submit_brief' && script.research !== undefined) {
            const reply = script.research[researchTurn++]
            if (reply === undefined) throw new Error('unscripted research turn')
            return sseResponse(reply)
          }
          if (name === 'detail_milestone' && script.detail !== undefined) {
            const reply = script.detail[detailTurn++]
            if (reply === undefined) throw new Error('unscripted detail turn')
            return sseResponse(reply)
          }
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

function resetWeb(): void {
  setWebSourceNetworkForTests(undefined)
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
    {
      id: 'guide',
      title: 'Spark SQL guide',
      url: 'https://spark.apache.org/docs/latest/sql-programming-guide.html',
      kind: 'docs',
      feasible: true,
    },
    {
      id: 'paper',
      title: 'Resilient Distributed Datasets',
      url: 'https://www.usenix.org/system/files/conference/nsdi12/nsdi12-final138.pdf',
      author: 'Matei Zaharia et al.',
      date: '2012',
      kind: 'paper',
      feasible: false,
    },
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

export {
  SPARK_BRIEF,
  SPARK_DRAFT,
  acceptedDirection,
  htmlPage,
  readProject,
  resetWeb,
  scriptModel,
  send,
  sparkProject,
}
export type { App, Script }
