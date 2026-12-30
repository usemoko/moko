import { expect, vi } from 'vite-plus/test'

import { lastUserText, sseResponse } from './chat/helpers'
import { harness } from './grounded-turns-harness'
import { toolReply } from './kimi-turn-helpers'
import { CHAT_COMPLETIONS_URL, kimiChatReply } from './kimi/helpers'
import { expectSseOk, readSse } from './sse'
import type { SseEvent } from './sse'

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

const GIST_MARKER = "only the learner's own messages from earlier chats"

interface Script {
  gist?: string
  intake?: Record<string, unknown>
  submit_brief?: Record<string, unknown> | 'fail'
  draft_graph?: Record<string, unknown>
  chat?: string[]
}

type Seen = Record<string, Record<string, any>[]> & { replies: string[] }

function scriptModel(script: Script): Seen {
  const replies = script.chat ?? [kimiChatReply('OK.')]
  const seen = { chat: [], gist: [], replies } as unknown as Seen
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
  return [first?.role === 'system' ? String(first.content) : '', lastUserText(body)].join('\n\n')
}

function toolNames(body: Record<string, any>): string[] {
  return ((body.tools ?? []) as { function: { name: string } }[]).map((tool) => tool.function.name)
}

async function startPlan(app: App, projectId: string): Promise<{ id: string; title: string }> {
  const response = await send(app, `/projects/${projectId}/direction/plan`)
  expect(response.status).toBe(201)
  return (await response.json()) as { id: string; title: string }
}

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

type Outcome = 'solved' | 'partial' | 'not_yet'

const CHOICE = {
  kind: 'choice',
  options: ['sum(x for x in xs if x % 2 == 0)', 'sum(xs)', 'len([x for x in xs if x % 2 == 0])'],
}

async function practiceItem(
  app: App,
  seen: Seen,
  chatId: string,
  outcome: Outcome,
  problem: Record<string, unknown> = {},
): Promise<string> {
  seen.replies.push(
    toolReply('propose_practice_problem', {
      statement: `Problem ${seen.replies.length}: sum the even numbers in a list.`,
      solution: 'sum(x for x in xs if x % 2 == 0)',
      tags: ['comprehensions'],
      format: CHOICE,
      ...problem,
    }),
  )
  const posed = await turn(app, { chatId, action: 'practice' })
  expect(posed.at(-1)?.event).toBe('done')
  const current = await app.request(`http://127.0.0.1/chats/${chatId}/practice`)
  const problemId = ((await current.json()) as { problem: { id: string } }).problem.id
  const submitted = await send(app, `/chats/${chatId}/practice/${problemId}`, {
    action: 'submit',
    response: 'My attempt.',
  })
  const attemptId = ((await submitted.json()) as { attempt: { id: string } }).attempt.id
  seen.replies.push(
    toolReply('give_attempt_feedback', { attemptId, text: `That is ${outcome}.`, outcome }),
  )
  const feedback = await turn(app, { chatId, action: 'feedback', problemId })
  expect(feedback.at(-1)?.event).toBe('done')
  return problemId
}

async function diagnosedPlan(script: Script = {}) {
  const context = await answeredPlan({ chat: [kimiChatReply('Three quick ones.')], ...script })
  const { app, seen, chat } = context
  seen.replies.push(kimiChatReply('Planning around pandas. A few problems first.'))
  await turn(app, { chatId: chat.id, text: 'Data engineering, pandas at work, 5h a week.' })
  await practiceItem(app, seen, chat.id, 'solved')
  await practiceItem(app, seen, chat.id, 'not_yet')
  seen.replies.push(kimiChatReply('Drafting from those two.'))
  return context
}

export {
  CHOICE,
  diagnosedPlan,
  practiceItem,
  BRIEF,
  DRAFT,
  GIST_MARKER,
  INTAKE,
  answeredPlan,
  pythonProject,
  readProject,
  scriptModel,
  send,
  startPlan,
  systemPrompt,
  toolNames,
  turn,
}
export type { App, Outcome, Script, Seen }
