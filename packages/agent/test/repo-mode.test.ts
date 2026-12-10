import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import { sseResponse } from './chat/helpers'
import {
  createProjectChat,
  findAccount,
  harness,
  listSessionAccounts,
} from './grounded-turns-harness'
import { CHAT_COMPLETIONS_URL, kimiChatReply } from './kimi/helpers'
import { expectSseOk, readSse } from './sse'
import type { SseEvent } from './sse'

const APP_SOURCE = 'export function addTodo(list, item) {\n  return list\n}\n'
const OUTSIDE = 'OUTSIDE_FILE_MUST_NOT_LEAK'
const STEP = 'Make addTodo in src/app.js return a new list that ends with item.'
const HIDDEN = 'return [...list, item]'

let base = ''
let root = ''

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'moko-repo-mode-'))
  root = join(base, 'todo')
  await mkdir(join(root, 'src'), { recursive: true })
  await writeFile(join(root, 'src', 'app.js'), APP_SOURCE)
  await writeFile(join(base, 'outside.txt'), OUTSIDE)
})

afterEach(async () => {
  vi.unstubAllGlobals()
  await rm(base, { recursive: true, force: true })
})

function chunk(delta: Record<string, unknown>, extra: Record<string, unknown> = {}): string {
  return `data: ${JSON.stringify({
    id: 'chatcmpl-test',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'k3',
    choices: [{ index: 0, ...delta }],
    ...extra,
  })}\n\n`
}

function toolReply(id: string, name: string, input: Record<string, unknown>): string {
  return [
    chunk({
      delta: {
        role: 'assistant',
        content: '',
        tool_calls: [
          { index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(input) } },
        ],
      },
    }),
    chunk(
      { delta: {}, finish_reason: 'tool_calls' },
      { usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 } },
    ),
    'data: [DONE]\n\n',
  ].join('')
}

function toolNames(body: Record<string, unknown>): string[] {
  const tools = Array.isArray(body.tools) ? (body.tools as { function?: { name?: string } }[]) : []
  return tools.map((tool) => tool.function?.name ?? '')
}

function mockSequence(replies: ((body: Record<string, unknown>) => string)[]) {
  const chats: Record<string, unknown>[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url !== CHAT_COMPLETIONS_URL) throw new Error(`unexpected fetch: ${url}`)
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      if (toolNames(body).includes('propose_teaching_policy')) {
        return sseResponse(kimiChatReply('{}'))
      }
      chats.push(body)
      const reply = replies[Math.min(chats.length - 1, replies.length - 1)]!
      return sseResponse(reply(body))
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

async function collect(response: Response): Promise<SseEvent[]> {
  expectSseOk(response)
  const events: SseEvent[] = []
  for await (const event of readSse(response.body as ReadableStream<Uint8Array>)) {
    events.push(event)
    if (event.event === 'done' || event.event === 'error') break
    if (event.event === 'confirmation-required') break
  }
  return events
}

async function setup() {
  const h = await harness('kimi')
  const account = findAccount(await listSessionAccounts(h.session), { provider: 'kimi-coding' })!
  const { projectId, chatId } = await createProjectChat(h.app, { goal: 'Build a todo app' })
  return { ...h, account, projectId, chatId }
}

describe('Repo mode routes (#162)', () => {
  it('attaches, reads and detaches a project folder', async () => {
    const { app, projectId } = await setup()
    expect(await (await send(app, `/projects/${projectId}/repo`, 'GET')).json()).toEqual({
      repo: null,
    })
    const attached = await send(app, `/projects/${projectId}/repo`, 'PUT', { rootPath: root })
    expect(attached.status).toBe(200)
    expect(await attached.json()).toMatchObject({ repo: { rootPath: root } })
    const detached = await send(app, `/projects/${projectId}/repo`, 'DELETE')
    expect(await detached.json()).toEqual({ repo: null })
  })

  it('rejects relative, missing and non-directory folders', async () => {
    const { app, projectId } = await setup()
    for (const rootPath of ['todo', join(base, 'missing'), join(base, 'outside.txt')]) {
      const response = await send(app, `/projects/${projectId}/repo`, 'PUT', { rootPath })
      expect(response.status).toBe(400)
    }
    const unknown = await send(app, '/projects/nope/repo', 'PUT', { rootPath: root })
    expect([400, 404]).toContain(unknown.status)
  })
})

describe('Repo mode turns (#162)', () => {
  it('asks for grounding consent before any repo code leaves the machine', async () => {
    const { app, projectId, chatId } = await setup()
    const chats = mockSequence([() => kimiChatReply('unused')])
    await send(app, `/projects/${projectId}/repo`, 'PUT', { rootPath: root })
    const events = await collect(await send(app, '/chat', 'POST', { chatId, text: 'Plan it' }))
    expect(events[0]?.event).toBe('confirmation-required')
    expect(chats).toHaveLength(0)
  })

  it('reads the repo, then records the next step as a practice problem', async () => {
    const { app, learning, account, projectId, chatId } = await setup()
    const chats = mockSequence([
      () => toolReply('call_read', 'read_repo_file', { path: 'src/app.js' }),
      () => toolReply('call_escape', 'read_repo_file', { path: '../outside.txt' }),
      () =>
        toolReply('call_step', 'propose_practice_problem', { statement: STEP, solution: HIDDEN }),
    ])
    await send(app, `/projects/${projectId}/repo`, 'PUT', { rootPath: root })
    learning.grounding.confirm(projectId, 'kimi-coding', account.key)

    const events = await collect(await send(app, '/chat', 'POST', { chatId, action: 'practice' }))
    expect(events.map((event) => event.event)).toContain('practice')
    expect(events.at(-1)?.event).toBe('done')
    expect(chats).toHaveLength(3)

    const names = toolNames(chats[0]!)
    expect(names).toEqual(
      expect.arrayContaining(['list_repo_files', 'read_repo_file', 'search_repo']),
    )
    expect(names.some((name) => /write|edit|exec|run|shell/u.test(name))).toBe(false)
    expect(JSON.stringify(chats[0]!.messages)).toContain('Repo mode')
    expect(JSON.stringify(chats[1]!.messages)).toContain('addTodo')
    expect(JSON.stringify(chats[2]!.messages)).toContain('outside the project folder')
    expect(JSON.stringify(chats)).not.toContain(OUTSIDE)

    const practice = learning.readPractice(chatId)
    expect(practice).toMatchObject({ statement: STEP, status: 'active' })
  })

  it('offers no repo tools under general help', async () => {
    const { app, projectId, chatId } = await setup()
    const chats = mockSequence([() => kimiChatReply('general')])
    await send(app, `/projects/${projectId}/repo`, 'PUT', { rootPath: root })
    await collect(
      await send(app, '/chat', 'POST', { chatId, text: 'Plan it', grounding: 'general-help' }),
    )
    expect(chats).toHaveLength(1)
    expect(toolNames(chats[0]!)).not.toContain('read_repo_file')
  })
})
