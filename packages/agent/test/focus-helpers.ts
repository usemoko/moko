import { createCredentialStore } from '@moko/agent-auth'
import type { AuthCredentialStore } from '@moko/agent-auth'
import { ChatConfirmationRequiredPayload } from '@moko/agent-contract'
import { createLearningStore } from '@moko/learning'
import type { LearningStore } from '@moko/learning'
import { Hono } from 'hono'
import { afterEach, expect, vi } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import { createAgentServer } from '../src/index'
import { createFocusHandlers } from '../src/routes/focus'
import { createSession } from '../src/session'
import { assistantReply, CHAT_CREDENTIAL, mockAnthropicApi, sseResponse } from './chat/helpers'
import { createTempCredentialStore } from './helpers'
import type { TempCredentialStore } from './helpers'
import { expectSseOk, readSse } from './sse'
import type { SseEvent } from './sse'

export { createChat, mockAnthropicApi } from './chat/helpers'

// oxlint-disable-next-line unicorn/no-null -- Focus wire fields use JSON null
const JSON_NULL = null

let temp = undefined as TempCredentialStore | undefined
const stores: AuthCredentialStore[] = []
const learningStores: LearningStore[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  for (const learning of learningStores.splice(0)) {
    learning.close()
  }
  await temp?.cleanup(stores.splice(0))
  temp = undefined
})

interface FocusHarness {
  app: Hono
  server: AgentApp
  learning: LearningStore
}

interface FocusView {
  chatId: string
  activity: { kind: string; text: string; createdAt: number }
  claims: { text: string; attemptIds: string[]; uncertain?: boolean }[]
  nextStep: { kind: string; text: string } | null
  generatedAt: number | null
}

interface FocusGetResult {
  status: number
  focus?: FocusView
  error?: unknown
}

interface DrainResult {
  names: string[]
  done?: Record<string, unknown>
  error?: string
  confirmation?: ChatConfirmationRequiredPayload
}

const ATTR = {
  text: 'placeholder',
  provider: 'anthropic',
  account: 'test@example.com',
  model: 'claude-sonnet-5-5',
} as const

async function focusHarness(): Promise<FocusHarness> {
  temp = await createTempCredentialStore()
  const store = openCredentialStore(temp.path)
  const learning = openLearningStore()
  const session = createSession({ credentialStore: store })
  const focus = createFocusHandlers(session, learning)
  const app = new Hono()
    .get('/chats/:chatId/focus', ...focus.read)
    .get('/chats/:chatId/focus/attempts/:attemptId', ...focus.inspect)
    .post('/chats/:chatId/focus/refresh', ...focus.refresh)
    .get('/projects/:projectId/focus', ...focus.readProject)
    .get('/projects/:projectId/focus/attempts/:attemptId', ...focus.inspectProject)
    .post('/projects/:projectId/focus/refresh', ...focus.refreshProject)
  return {
    app,
    server: createAgentServer({ session, learningStore: learning }),
    learning,
  }
}

function openCredentialStore(path: string): AuthCredentialStore {
  const store = createCredentialStore(path)
  stores.push(store)
  store.upsertAuthCredential('anthropic', CHAT_CREDENTIAL)
  return store
}

function openLearningStore(): LearningStore {
  const learning = createLearningStore(':memory:')
  learningStores.push(learning)
  return learning
}

function seedProblem(
  learning: LearningStore,
  chatId: string,
  input: { id: string; statement: string; solution?: string },
): void {
  const ok = learning.commitTurn(
    chatId,
    'Please give me a fresh practice problem.',
    { ...ATTR, text: input.statement },
    [
      {
        kind: 'problem',
        id: input.id,
        statement: input.statement,
        solution: input.solution ?? 'hidden-solution',
      },
    ],
  )
  expect(ok).toBe(true)
}

function readFocusView(value: unknown): FocusView {
  if (!value || typeof value !== 'object' || !('focus' in value)) {
    throw new Error('missing focus envelope')
  }
  const { focus } = value as { focus: unknown }
  if (!focus || typeof focus !== 'object') {
    throw new Error('missing focus object')
  }
  return focus as FocusView
}

async function getFocus(app: Hono, chatId: string): Promise<FocusGetResult> {
  const response = await app.request(`http://127.0.0.1/chats/${chatId}/focus`)
  const json: unknown = await response.json()
  if (response.status !== 200) {
    return { status: response.status, error: json }
  }
  return { status: 200, focus: readFocusView(json) }
}

async function refreshFocus(app: Hono, chatId: string) {
  const response = await app.request(`http://127.0.0.1/chats/${chatId}/focus/refresh`, {
    method: 'POST',
  })
  if (response.body === JSON_NULL) {
    throw new Error('focus refresh missing body')
  }
  return { response, events: readSse(response.body) }
}

function takeTerminal(frame: SseEvent): {
  done?: Record<string, unknown>
  error?: string
} {
  if (frame.event === 'done') {
    return { done: JSON.parse(frame.data) as Record<string, unknown> }
  }
  if (frame.event === 'error') {
    const payload = JSON.parse(frame.data) as { message?: string }
    return {
      error: typeof payload.message === 'string' ? payload.message : frame.data,
    }
  }
  return {}
}

function applyFrame(acc: DrainResult, frame: SseEvent): boolean {
  acc.names.push(frame.event)
  if (frame.event === 'confirmation-required') {
    acc.confirmation = ChatConfirmationRequiredPayload.assert(JSON.parse(frame.data))
    return true
  }
  const { done, error } = takeTerminal(frame)
  if (done !== undefined) {
    acc.done = done
    return true
  }
  if (error !== undefined) {
    acc.error = error
    return true
  }
  return false
}

/**
 * Drain SSE until a terminal frame. Frames must stay ordered.
 *
 * @param {AsyncGenerator<SseEvent>} events - SSE frames
 * @returns {Promise<DrainResult>} drain result
 */
async function drainRefresh(events: AsyncGenerator<SseEvent>): Promise<DrainResult> {
  const acc: DrainResult = { names: [] }
  // oxlint-disable-next-line no-await-in-loop -- SSE frames must be consumed strictly in order
  for await (const frame of events) {
    if (applyFrame(acc, frame)) {
      break
    }
  }
  return acc
}

async function refreshJson(app: Hono, chatId: string, payload: unknown): Promise<DrainResult> {
  mockAnthropicApi({
    messages: () => sseResponse(assistantReply(JSON.stringify(payload))),
  })
  const refresh = await refreshFocus(app, chatId)
  expectSseOk(refresh.response)
  return drainRefresh(refresh.events)
}

function seedSubmittedAttempt(input: {
  learning: LearningStore
  chatId: string
  problemId: string
  statement: string
  response: string
}): string {
  const { learning, chatId, problemId, statement, response } = input
  seedProblem(learning, chatId, { id: problemId, statement })
  const attemptId = learning.practiceAction(chatId, problemId, {
    action: 'submit',
    response,
  })?.attempt?.id
  expect(attemptId).toBeTypeOf('string')
  return attemptId as string
}

export {
  ATTR,
  drainRefresh,
  focusHarness,
  getFocus,
  JSON_NULL,
  refreshFocus,
  refreshJson,
  seedProblem,
  seedSubmittedAttempt,
}
export type { DrainResult, FocusGetResult, FocusHarness, FocusView }
