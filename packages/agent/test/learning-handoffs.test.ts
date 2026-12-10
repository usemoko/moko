import { createCredentialStore } from '@moko/agent-auth'
import type { AuthCredentialStore } from '@moko/agent-auth'
import { createLearningStore } from '@moko/learning'
import type { LearningStore } from '@moko/learning'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createAgentServer } from '../src/index'
import type { AgentApp } from '../src/index'
import { createSession } from '../src/session'
import {
  CHAT_CREDENTIAL,
  createChat,
  jsonError,
  mockAnthropicApi,
  sseResponse,
  type MessagesRequest,
} from './chat/helpers'
import { createTempCredentialStore } from './helpers'
import type { TempCredentialStore } from './helpers'
import { expectSseOk, readSse } from './sse'

const STATEMENT = 'Why can a quorum read return stale data?'
const SOLUTION = 'handoff-prepared-solution-hidden'
const HINT = 'handoff-hint-overlapping-quorums'
const DRAFT = 'handoff-draft-reasoning'
const RESPONSE = 'Because R + W must exceed N for overlap.'
const FEEDBACK = 'handoff-feedback-on-overlap'

let temp = undefined as TempCredentialStore | undefined
const stores: AuthCredentialStore[] = []
const learningStores: LearningStore[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  for (const learning of learningStores.splice(0)) learning.close()
  await temp?.cleanup(stores.splice(0))
  temp = undefined
})

function boot(): AgentApp {
  const store = createCredentialStore(temp!.path)
  stores.push(store)
  const learning = createLearningStore(temp!.learningPath)
  learningStores.push(learning)
  return createAgentServer({
    session: createSession({ credentialStore: store }),
    learningStore: learning,
  })
}

async function firstBoot(): Promise<AgentApp> {
  temp = await createTempCredentialStore()
  const app = boot()
  stores[0]!.upsertAuthCredential('anthropic', CHAT_CREDENTIAL)
  return app
}

function restart(): AgentApp {
  for (const store of stores.splice(0)) store.close()
  for (const learning of learningStores.splice(0)) learning.close()
  return boot()
}

function oneTool(name: string, input: Record<string, unknown>): string {
  const frame = (event: string, data: Record<string, unknown>) =>
    `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
  return [
    frame('message_start', {
      type: 'message_start',
      message: {
        id: 'msg_tool',
        type: 'message',
        role: 'assistant',
        model: 'claude-sonnet-5-5',
        content: [],
        usage: { input_tokens: 8, output_tokens: 0 },
      },
    }),
    frame('content_block_start', {
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'tool_use', id: 'toolu_handoff', name, input: {} },
    }),
    frame('content_block_delta', {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) },
    }),
    frame('content_block_stop', { type: 'content_block_stop', index: 0 }),
    frame('message_delta', {
      type: 'message_delta',
      delta: { stop_reason: 'tool_use' },
      usage: { output_tokens: 4 },
    }),
    frame('message_stop', { type: 'message_stop' }),
  ].join('')
}

function offersPropose(request: MessagesRequest): boolean {
  return JSON.stringify(request.body.tools ?? []).includes('propose_practice_problem')
}

async function turn(app: AgentApp, body: Record<string, unknown>) {
  const response = await app.request('http://127.0.0.1/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  expectSseOk(response)
  const events: { event: string; data: string }[] = []
  for await (const event of readSse(response.body as ReadableStream<Uint8Array>)) {
    events.push(event)
    if (event.event === 'done' || event.event === 'error') break
  }
  const find = (name: string) => events.find((event) => event.event === name)
  return { events, find, raw: JSON.stringify(events) }
}

async function json(app: AgentApp, path: string, init?: { method: string; body?: unknown }) {
  const response = await app.request(`http://127.0.0.1${path}`, {
    method: init?.method ?? 'GET',
    headers: { 'content-type': 'application/json' },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  })
  const text = await response.text()
  return { status: response.status, body: (text ? JSON.parse(text) : null) as any }
}

const practiceOf = async (app: AgentApp, chatId: string) =>
  (await json(app, `/chats/${chatId}/practice`)).body.problem

const act = (app: AgentApp, chatId: string, problemId: string, body: Record<string, unknown>) =>
  json(app, `/chats/${chatId}/practice/${problemId}`, { method: 'POST', body })

describe('desktop learning handoffs (#103)', () => {
  it('reopens the same draft and assisted attempt after restart, retries failed feedback on the one attempt, and includes the chat in a Project without promoting it', async () => {
    let feedbackFails = true
    let submittedId = ''
    const api = mockAnthropicApi({
      messages: (request) => {
        if (offersPropose(request)) {
          return sseResponse(
            oneTool('propose_practice_problem', { statement: STATEMENT, solution: SOLUTION }),
          )
        }
        const tools = JSON.stringify(request.body.tools ?? [])
        if (tools.includes('give_attempt_feedback')) {
          if (feedbackFails) return jsonError(500, 'api_error', 'feedback exploded')
          return sseResponse(
            oneTool('give_attempt_feedback', { attemptId: submittedId, text: FEEDBACK }),
          )
        }
        return sseResponse(oneTool('offer_hint', { text: HINT }))
      },
    })
    let app = await firstBoot()
    const chat = await createChat(app)

    const opened = await turn(app, { chatId: chat.id, action: 'practice' })
    const problemId = String(JSON.parse(opened.find('practice')!.data).id)
    expect(opened.raw).not.toContain(SOLUTION)

    const offered = await turn(app, { chatId: chat.id, text: 'Get help: a hint please' })
    expect(offered.raw).not.toContain(HINT)
    const hintId = String(JSON.parse(offered.find('hint-offered')!.data).id)
    expect((await act(app, chat.id, problemId, { action: 'accept-hint', hintId })).status).toBe(200)
    expect(
      (await act(app, chat.id, problemId, { action: 'leave', draft: DRAFT })).body,
    ).toMatchObject({ status: 'left', draft: DRAFT })

    app = restart()
    const reopened = await practiceOf(app, chat.id)
    expect(reopened).toMatchObject({
      id: problemId,
      statement: STATEMENT,
      status: 'left',
      draft: DRAFT,
      help: [expect.objectContaining({ kind: 'hint', text: HINT })],
    })
    expect(JSON.stringify(reopened)).not.toContain(SOLUTION)
    expect((await act(app, chat.id, problemId, { action: 'resume' })).body).toMatchObject({
      status: 'active',
      draft: DRAFT,
    })

    const submitted = await act(app, chat.id, problemId, { action: 'submit', response: RESPONSE })
    expect(submitted.body).not.toHaveProperty('solution')
    expect(submitted.body).toMatchObject({
      status: 'submitted',
      attempt: { classification: 'assisted', response: RESPONSE },
    })
    const attemptId = String(submitted.body.attempt.id)
    submittedId = attemptId

    const failed = await turn(app, { chatId: chat.id, action: 'feedback', problemId })
    expect(failed.find('error')).toBeDefined()
    expect(failed.find('done')).toBeUndefined()

    app = restart()
    const afterFailure = await practiceOf(app, chat.id)
    expect(afterFailure).toMatchObject({
      status: 'submitted',
      attempt: { id: attemptId, classification: 'assisted' },
    })
    expect(afterFailure).not.toHaveProperty('solution')
    expect(afterFailure.attempt.feedback).toBeUndefined()
    const shown = await act(app, chat.id, problemId, { action: 'reveal' })
    expect(shown.body).toMatchObject({
      status: 'submitted',
      solution: SOLUTION,
      attempt: { id: attemptId, classification: 'assisted' },
    })

    feedbackFails = false
    const retried = await turn(app, { chatId: chat.id, action: 'feedback', problemId })
    expect(retried.find('done')).toBeDefined()
    const retryRequest = api.messages.at(-1)!
    expect(JSON.stringify(retryRequest.body)).toContain(attemptId)
    expect(JSON.stringify(retryRequest.body)).toContain(RESPONSE)
    expect(await practiceOf(app, chat.id)).toMatchObject({
      attempt: { id: attemptId, classification: 'assisted', feedback: { text: FEEDBACK } },
    })

    const created = await json(app, '/projects', {
      method: 'POST',
      body: {
        title: 'Quorums',
        goal: 'Diagnose stale quorum reads',
        path: [],
        nextStep: null,
        includeChatId: chat.id,
      },
    })
    expect(created.status).toBe(201)
    const projectId = String(created.body.id)

    app = restart()
    const moved = await json(app, `/chats/${chat.id}`)
    expect(moved.body.chat ?? moved.body).toMatchObject({ projectId })
    expect(await practiceOf(app, chat.id)).toMatchObject({
      id: problemId,
      attempt: { id: attemptId, classification: 'assisted', feedback: { text: FEEDBACK } },
    })
    const inspected = await json(app, `/projects/${projectId}/focus/attempts/${attemptId}`)
    expect(inspected.status).toBe(200)
    expect(JSON.stringify(inspected.body)).toContain(RESPONSE)
    const sources = await json(app, `/projects/${projectId}/sources`)
    expect(sources.status).toBe(200)
    expect(JSON.stringify(sources.body)).not.toContain(HINT)
    expect(JSON.stringify(sources.body)).not.toContain(RESPONSE)
    expect(sources.body.sources ?? sources.body).toEqual([])
  })

  it('never makes an invalid proposal a resumable problem, even after restart', async () => {
    const api = mockAnthropicApi({
      messages: () =>
        sseResponse(oneTool('propose_practice_problem', { statement: STATEMENT, solution: '' })),
    })
    let app = await firstBoot()
    const chat = await createChat(app)

    const opened = await turn(app, { chatId: chat.id, action: 'practice' })
    expect(opened.find('practice')).toBeUndefined()
    expect(await practiceOf(app, chat.id)).toBeNull()

    app = restart()
    expect(await practiceOf(app, chat.id)).toBeNull()
    vi.unstubAllGlobals()
    const next = mockAnthropicApi({
      messages: () => sseResponse(oneTool('offer_hint', { text: HINT })),
    })
    await turn(app, { chatId: chat.id, text: 'Continue' })
    expect(api.messages.length).toBeGreaterThan(0)
    for (const request of next.messages) {
      expect(JSON.stringify(request.body)).not.toContain(STATEMENT)
    }
  })
})
