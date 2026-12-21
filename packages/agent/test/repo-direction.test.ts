import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import { lastUserText, sseResponse } from './chat/helpers'
import { findAccount, harness, listSessionAccounts } from './grounded-turns-harness'
import { toolReply } from './kimi-turn-helpers'
import { CHAT_COMPLETIONS_URL, kimiChatReply } from './kimi/helpers'
import {
  acceptedDirection,
  readProject,
  resetWeb,
  scriptModel,
  send as sendJson,
} from './path-drafting-helpers'
import { expectSseOk, readSse } from './sse'
import type { SseEvent } from './sse'

const APP_SOURCE = 'export function addTodo(list, item) {\n  return list\n}\n'
const BUILD_ONE = 'Make addTodo return a new list that ends with item'
const BUILD_TWO = 'Add removeTodo next to addTodo'

let base = ''
let root = ''

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'moko-repo-direction-'))
  root = join(base, 'todo')
  await mkdir(join(root, 'src'), { recursive: true })
  await writeFile(join(root, 'src', 'app.js'), APP_SOURCE)
})

afterEach(async () => {
  vi.unstubAllGlobals()
  resetWeb()
  await rm(base, { recursive: true, force: true })
})

type Reply = string | ((body: Record<string, unknown>) => string)

function mockChat(replies: Reply[]): Record<string, unknown>[] {
  const chats: Record<string, unknown>[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url !== CHAT_COMPLETIONS_URL) throw new Error(`unexpected fetch: ${url}`)
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      if (JSON.stringify(body.tools ?? []).includes('propose_teaching_policy')) {
        return sseResponse(kimiChatReply('{}'))
      }
      chats.push(body)
      const reply = replies[Math.min(chats.length - 1, replies.length - 1)]!
      return sseResponse(typeof reply === 'string' ? reply : reply(body))
    }),
  )
  return chats
}

async function send(app: AgentApp, path: string, method: string, body?: unknown) {
  return app.request(`http://127.0.0.1${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
}

async function turn(app: AgentApp, body: Record<string, unknown>): Promise<SseEvent[]> {
  const response = await send(app, '/chat', 'POST', body)
  expectSseOk(response)
  const events: SseEvent[] = []
  for await (const event of readSse(response.body as ReadableStream<Uint8Array>)) {
    events.push(event)
    if (event.event === 'done' || event.event === 'error') break
    if (event.event === 'confirmation-required') break
  }
  return events
}

function systemPrompt(body: Record<string, unknown>): string {
  const messages = body.messages as { role: string; content: unknown }[]
  return messages
    .filter((message) => message.role === 'system')
    .map((message) => JSON.stringify(message.content))
    .concat(JSON.stringify(lastUserText(body)))
    .join('\n')
}

function milestone(id: string, outcome: string, tags: string[], requires: string[] = []) {
  return { id, outcome, conceptTags: tags, sources: [], requires }
}

const TODO_GRAPH = {
  milestones: [
    {
      ...milestone('lists', 'Update lists without mutating them', ['immutability']),
      steps: [
        {
          kind: 'build',
          text: BUILD_ONE,
          conceptTags: ['immutability'],
          stage: 'Stage 1 of 2',
          repo: { files: ['src/app.js'] },
        },
        {
          kind: 'build',
          text: BUILD_TWO,
          conceptTags: ['immutability'],
          stage: 'Stage 2 of 2',
          repo: { files: ['src/app.js'] },
        },
        { kind: 'read', text: 'Read about structural sharing', conceptTags: [] },
      ],
    },
    milestone('state', 'Keep app state in one place', ['state']),
    milestone('persist', 'Save todos between runs', ['persistence'], ['lists', 'state']),
  ],
  suggestedNext: 'lists',
}

async function project(graph: unknown = TODO_GRAPH) {
  const h = await harness('kimi')
  const account = findAccount(await listSessionAccounts(h.session), { provider: 'kimi-coding' })!
  const created = h.learning.createProject({
    title: 'Todo app',
    goal: 'Build a todo app',
    path: ['Write addTodo'],
    nextStep: 'Write addTodo',
  })
  if (graph !== undefined) {
    const proposal = h.learning.proposePath(created.id, {
      graph: graph as never,
      reason: 'Drafted for the test.',
    })
    const accepted = await send(h.app, `/projects/${created.id}/path-proposal/accept`, 'POST', {
      proposalId: proposal.id,
    })
    expect(accepted.status).toBe(200)
  }
  const chat = h.learning.createChat(created.id)
  const read = async (): Promise<Record<string, any>> => {
    const listed = (await (await h.app.request('http://127.0.0.1/projects')).json()) as {
      projects: Record<string, any>[]
    }
    return listed.projects.find((p) => p.id === created.id)!
  }
  const attach = async () => {
    const response = await send(h.app, `/projects/${created.id}/repo`, 'PUT', { rootPath: root })
    expect(response.status).toBe(200)
    h.learning.grounding.confirm(created.id, 'kimi-coding', account.key)
  }
  return { ...h, account, projectId: created.id, chatId: chat.id, read, attach }
}

describe('Repo mode with a direction', () => {
  it('poses the current path step as the Practice problem, and the in-repo attempt counts', async () => {
    const { app, learning, chatId, read, attach } = await project()
    await attach()
    const chats = mockChat([
      toolReply('read_repo_file', { path: 'src/app.js' }),
      toolReply('propose_practice_problem', {
        statement: `${BUILD_ONE} in src/app.js.`,
        solution: 'return [...list, item]',
        tags: ['immutability'],
      }),
    ])

    const events = await turn(app, { chatId, action: 'practice' })
    expect(events.map((event) => event.event)).toContain('practice')

    const prompt = systemPrompt(chats[0]!)
    expect(prompt).toContain(BUILD_ONE)
    expect(prompt).toContain('src/app.js')
    expect(prompt).not.toContain('Plan the work as small ordered steps')

    const practice = learning.readPractice(chatId)!
    const submitted = await send(app, `/chats/${chatId}/practice/${practice.id}`, 'POST', {
      action: 'submit',
      response: 'Changed addTodo in src/app.js',
    })
    expect(submitted.status).toBe(200)
    const attemptId = ((await submitted.json()) as { attempt: { id: string } }).attempt.id

    mockChat([
      toolReply('read_repo_file', { path: 'src/app.js' }),
      toolReply('give_attempt_feedback', { attemptId, text: 'Works.', outcome: 'solved' }),
    ])
    await turn(app, { chatId, action: 'feedback', problemId: practice.id })

    const { progress, graph } = await read()
    const [first] = graph.milestones[0].steps
    const steps = progress.milestones.find((m: any) => m.id === graph.suggestedNext).steps
    expect(steps.find((s: any) => s.id === first.id).state).toBe('solved')
  })
})

describe('Detailing in a folder Project', () => {
  it('reads the folder and names files in Build steps', async () => {
    const { app, project, graph, idOf } = await acceptedDirection()
    await sendJson(app, `/projects/${project.id}/repo`, { rootPath: root }, 'PUT')
    const joins = idOf('Join two DataFrames')
    const seen = scriptModel({
      submit_brief: { sources: [], versions: [], concepts: [{ tag: 'joins' }], edges: [] },
      detail: [
        toolReply('read_repo_file', { path: 'src/app.js' }),
        toolReply('detail_milestone', {
          steps: [
            { kind: 'practice', text: 'Join two small lists of records' },
            { kind: 'build', text: 'Join todos to their owners', files: ['src/app.js'] },
            { kind: 'build', text: 'Index owners before joining', files: ['src/app.js'] },
          ],
        }),
      ],
    })

    await sendJson(
      app,
      `/projects/${project.id}/direction`,
      { ...graph, suggestedNext: joins },
      'PUT',
    )
    await vi.waitFor(async () => {
      expect((await readProject(app, project.id)).detailing).toBeUndefined()
    })

    const first = seen.detail_milestone![0]!
    expect(JSON.stringify(first.tools)).toContain('read_repo_file')
    expect(JSON.stringify(first)).toContain('in named files')
    expect(JSON.stringify(seen.detail_milestone![1])).toContain('addTodo')
    const proposal = (await readProject(app, project.id)).pathProposal
    const steps = proposal.graph.milestones.find((m: any) => m.id === joins).steps
    expect(steps.map((s: any) => [s.kind, s.repo])).toEqual([
      ['practice', undefined],
      ['build', { files: ['src/app.js'] }],
      ['build', { files: ['src/app.js'] }],
    ])
  })

  it('rejects in-repo Build steps that name no files', async () => {
    const { app, project, graph, idOf } = await acceptedDirection()
    await sendJson(app, `/projects/${project.id}/repo`, { rootPath: root }, 'PUT')
    const joins = idOf('Join two DataFrames')
    scriptModel({
      submit_brief: { sources: [], versions: [], concepts: [{ tag: 'joins' }], edges: [] },
      detail_milestone: {
        steps: [
          { kind: 'build', text: 'Join todos to their owners' },
          { kind: 'build', text: 'Index owners before joining' },
        ],
      },
    })

    await sendJson(
      app,
      `/projects/${project.id}/direction`,
      { ...graph, suggestedNext: joins },
      'PUT',
    )
    await vi.waitFor(async () => {
      expect((await readProject(app, project.id)).detailing).toBeUndefined()
    })
    expect((await readProject(app, project.id)).pathProposal).toBeUndefined()
  })
})

describe('The research pass in a folder Project', () => {
  it('sees only package names and versions from the manifests', async () => {
    const SECRET = 'INTERNAL_CODENAME_MUST_NOT_LEAK'
    await writeFile(
      join(root, 'package.json'),
      JSON.stringify({
        name: 'todo',
        description: SECRET,
        scripts: { deploy: `curl https://${SECRET}.example` },
        dependencies: { react: '^18.3.1' },
        devDependencies: { vitest: '3.2.4' },
      }),
    )
    await writeFile(join(root, 'requirements.txt'), `fastapi==0.115.0\n# ${SECRET}\n`)
    await writeFile(
      join(root, 'Cargo.toml'),
      `[package]\nname = "${SECRET}"\n\n[dependencies]\nserde = { version = "1.0", features = ["derive"] }\n`,
    )
    const { app, project } = await acceptedDirection()
    await sendJson(app, `/projects/${project.id}/repo`, { rootPath: root }, 'PUT')
    const seen = scriptModel({
      submit_brief: { sources: [], versions: [], concepts: [{ tag: 'dataframes' }], edges: [] },
      draft_graph: {
        milestones: [
          {
            id: 'a',
            outcome: 'A',
            concepts: ['dataframes'],
            steps: [
              { kind: 'practice', text: 'Do a' },
              { kind: 'read', text: 'Read a' },
            ],
          },
          { id: 'b', outcome: 'B', concepts: ['dataframes'] },
          { id: 'c', outcome: 'C', concepts: ['dataframes'] },
        ],
        suggestedNext: 'a',
        reason: 'x',
      },
    })

    await sendJson(app, `/projects/${project.id}/direction/draft`, {})

    const research = JSON.stringify(seen.submit_brief![0])
    expect(research).toContain('react ^18.3.1')
    expect(research).toContain('vitest 3.2.4')
    expect(research).toContain('fastapi 0.115.0')
    expect(research).toContain('serde 1.0')
    expect(research).not.toContain(SECRET)
    expect(research).not.toContain('addTodo')
    expect(research).not.toContain(root)
  })
})

const CHAT_BUILDS = {
  ...TODO_GRAPH,
  milestones: TODO_GRAPH.milestones.map((m) =>
    m.steps === undefined ? m : { ...m, steps: m.steps.map(({ repo: _repo, ...step }) => step) },
  ),
}

describe('Attaching or removing a folder', () => {
  it('offers once to move the Build steps into the repo, and drafts the move with files', async () => {
    const { app, learning, projectId, chatId, read, attach } = await project(CHAT_BUILDS)
    await attach()
    const first = mockChat([kimiChatReply('Want me to move the Build steps into your repo?')])
    await turn(app, { chatId, text: 'I attached my folder.' })
    expect(systemPrompt(first[0]!)).toContain('offer once to move')

    const lists = (await read()).graph.suggestedNext
    const seen = scriptModel({
      draft_graph: {
        milestones: [
          {
            id: lists,
            outcome: 'Update lists without mutating them',
            concepts: ['immutability'],
            steps: [
              { kind: 'build', text: BUILD_ONE, files: ['src/app.js'] },
              { kind: 'build', text: BUILD_TWO, files: ['src/app.js'] },
              { kind: 'read', text: 'Read about structural sharing' },
            ],
          },
          ...(await read()).graph.milestones
            .filter((m: any) => m.id !== lists)
            .map((m: any) => ({ id: m.id, outcome: m.outcome, concepts: m.conceptTags })),
        ],
        suggestedNext: lists,
        reason: 'Your Build steps now happen in src/app.js.',
      },
      chat: [
        toolReply('propose_path_update', {
          change: 'Move the Build steps of the Suggested next into src/app.js',
          why: 'The learner attached their folder and said yes.',
          milestoneIds: [lists],
        }),
        kimiChatReply('Here is the move.'),
      ],
    })
    await turn(app, { chatId, text: 'Yes, move them.' })

    expect(systemPrompt(seen.chat![0]!)).not.toContain('offer once to move')
    expect(JSON.stringify(seen.draft_graph![0])).toContain('in named files')
    const proposal = (await read()).pathProposal
    const steps = proposal.graph.milestones.find((m: any) => m.id === lists).steps
    expect(steps.map((s: any) => s.repo)).toEqual([
      { files: ['src/app.js'] },
      { files: ['src/app.js'] },
      undefined,
    ])
    expect(learning.repo.read(projectId)).toBeDefined()
  })

  it('makes no offer when the Build steps are already in the repo', async () => {
    const { app, chatId, attach } = await project()
    await attach()
    const chats = mockChat([kimiChatReply('OK.')])
    await turn(app, { chatId, text: 'I attached my folder.' })
    expect(systemPrompt(chats[0]!)).not.toContain('offer once to move')
  })

  it('launches in-repo Build steps as ordinary chat steps once the folder is removed', async () => {
    const { app, projectId, chatId, attach } = await project()
    await attach()
    await send(app, `/projects/${projectId}/repo`, 'DELETE')
    const chats = mockChat([
      toolReply('propose_practice_problem', {
        statement: BUILD_ONE,
        solution: 'return [...list, item]',
        tags: ['immutability'],
      }),
    ])

    await turn(app, { chatId, action: 'practice' })

    expect(toolNames(chats[0]!)).not.toContain('read_repo_file')
    const prompt = systemPrompt(chats[0]!)
    expect(prompt).not.toContain('Repo mode')
    expect(prompt).not.toContain('src/app.js')
  })
})

function toolNames(body: Record<string, unknown>): string[] {
  const tools = Array.isArray(body.tools) ? (body.tools as { function?: { name?: string } }[]) : []
  return tools.map((tool) => tool.function?.name ?? '')
}

describe('The planning chat in a folder Project', () => {
  it('may read the folder for context, and never counts its code as evidence', async () => {
    const { app, projectId, attach } = await project(undefined)
    await attach()
    const started = await send(app, `/projects/${projectId}/direction/plan`, 'POST')
    const plan = (await started.json()) as { id: string }
    const chats = mockChat([
      toolReply('read_repo_file', { path: 'src/app.js' }),
      kimiChatReply('I see a todo list in src/app.js. What do you want it to do next?'),
    ])

    await turn(app, { chatId: plan.id, action: 'plan' })

    expect(toolNames(chats[0]!)).toEqual(
      expect.arrayContaining(['list_repo_files', 'read_repo_file', 'search_repo']),
    )
    expect(JSON.stringify(chats[1]!.messages)).toContain('addTodo')
    const prompt = systemPrompt(chats[0]!)
    expect(prompt).toContain('never evidence')
    expect(prompt).toContain('standalone')
    expect(prompt).not.toContain('Plan the work as small ordered steps')
  })
})
