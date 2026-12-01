import { expect } from 'vite-plus/test'

import type { AgentApp } from '../../src/index'
import { expectSseOk, readSse } from '../sse'
import type { SseEvent } from '../sse'
import type { SelectionBody } from './fixtures'
import { expectSelection, MODEL_A } from './fixtures'

interface PracticePost {
  app: AgentApp
  chatId: string
  problemId: string
  body: Record<string, unknown>
}

interface DrainResult {
  practice?: Record<string, unknown>
  hintOffered?: Record<string, unknown>
  done?: Record<string, unknown>
  error?: string
}

interface ContinueTurn {
  app: AgentApp
  chatId: string
  text: string
  selection: SelectionBody
}

function frame(name: string, data: Record<string, unknown>): string {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`
}

function toolUseReply(name: string, input: Record<string, unknown>): string {
  return [
    frame('message_start', {
      type: 'message_start',
      message: {
        id: 'msg_tool',
        type: 'message',
        role: 'assistant',
        model: MODEL_A,
        content: [],
        usage: { input_tokens: 8, output_tokens: 0 },
      },
    }),
    frame('content_block_start', {
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'tool_use', id: 'toolu_continuity_1', name, input: {} },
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

async function postChatBody(
  app: AgentApp,
  body: Record<string, unknown>,
): Promise<{ response: Response; events: AsyncGenerator<SseEvent> }> {
  const response = await app.request('http://127.0.0.1/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { response, events: readSse(response.body as ReadableStream<Uint8Array>) }
}

function practiceUrl(post: PracticePost): string {
  return `http://127.0.0.1/chats/${post.chatId}/practice/${post.problemId}`
}

async function postPractice(
  post: PracticePost,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await post.app.request(practiceUrl(post), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(post.body),
  })
  const body = (await response.json()) as Record<string, unknown>
  return { status: response.status, body }
}

async function readPractice(
  app: AgentApp,
  chatId: string,
): Promise<{ problem: Record<string, unknown> }> {
  const response = await app.request(`http://127.0.0.1/chats/${chatId}/practice`)
  expect(response.status).toBe(200)
  return (await response.json()) as { problem: Record<string, unknown> }
}

async function chatDetail(
  app: AgentApp,
  chatId: string,
): Promise<{ messages: { text?: string }[] }> {
  const response = await app.request(`http://127.0.0.1/chats/${chatId}`)
  expect(response.status).toBe(200)
  return (await response.json()) as { messages: { text?: string }[] }
}

function parsedRecord(data: string): Record<string, unknown> {
  return JSON.parse(data) as Record<string, unknown>
}

function applyDrainEvent(acc: DrainResult, event: SseEvent): DrainResult {
  if (event.event === 'practice') {
    return { ...acc, practice: parsedRecord(event.data) }
  }
  if (event.event === 'hint-offered') {
    return { ...acc, hintOffered: parsedRecord(event.data) }
  }
  if (event.event === 'done') {
    return { ...acc, done: parsedRecord(event.data) }
  }
  if (event.event === 'error') {
    return { ...acc, error: event.data }
  }
  return acc
}

function isTerminal(event: string): boolean {
  return event === 'done' || event === 'error'
}

async function readUntilTerminal(
  events: AsyncGenerator<SseEvent>,
  acc: DrainResult,
): Promise<DrainResult> {
  const next = await events.next()
  if (next.done) {
    return acc
  }
  const updated = applyDrainEvent(acc, next.value)
  if (isTerminal(next.value.event)) {
    return updated
  }
  return readUntilTerminal(events, updated)
}

function drain(events: AsyncGenerator<SseEvent>): Promise<DrainResult> {
  return readUntilTerminal(events, {})
}

function expectTurnSettled(drained: DrainResult, selection: SelectionBody): void {
  expect(drained.error).toBeUndefined()
  expect(drained.practice).toBeUndefined()
  expect(drained.done).toMatchObject(selection)
}

async function continueOnSelection(turn: ContinueTurn): Promise<void> {
  await expectSelection(turn.app, turn.selection)
  const posted = await postChatBody(turn.app, { chatId: turn.chatId, text: turn.text })
  expectSseOk(posted.response)
  const drained = await drain(posted.events)
  expectTurnSettled(drained, turn.selection)
  await expectSelection(turn.app, turn.selection)
}

export {
  chatDetail,
  continueOnSelection,
  drain,
  postChatBody,
  postPractice,
  readPractice,
  toolUseReply,
}
export type { DrainResult }
