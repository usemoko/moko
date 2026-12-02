import { expect } from 'vite-plus/test'

import type { AgentApp } from '../src/index'

interface SseEvent {
  event: string
  data: string
}

async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<SseEvent> {
  const reader = body.getReader()
  try {
    yield* readFrames(reader)
  } finally {
    reader.releaseLock()
  }
}

async function* readFrames(
  reader: ReadableStreamDefaultReader<Uint8Array>,
): AsyncGenerator<SseEvent> {
  const decoder = new TextDecoder()
  const buffer: { text: string } = { text: '' }
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- SSE frames must be consumed strictly in order
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    buffer.text += decoder.decode(value, { stream: true })
    yield* drainReady(buffer)
  }
}

function* drainReady(buffer: { text: string }): Generator<SseEvent> {
  let boundary = buffer.text.indexOf('\n\n')
  while (boundary !== -1) {
    yield parseSseBlock(buffer.text.slice(0, boundary))
    buffer.text = buffer.text.slice(boundary + 2)
    boundary = buffer.text.indexOf('\n\n')
  }
}

function parseSseBlock(raw: string): SseEvent {
  const matched = /^event: (?<name>.*)$/mu.exec(raw)
  const event = matched?.groups?.name ?? 'message'
  const data = raw
    .split('\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => line.slice(6))
    .join('\n')
  return { event, data }
}

async function nextEvent(events: AsyncGenerator<SseEvent>): Promise<SseEvent> {
  const result = await events.next()
  return result.value as SseEvent
}

async function expectEvent(events: AsyncGenerator<SseEvent>, name: string): Promise<SseEvent> {
  const event = await nextEvent(events)
  expect(event.event).toBe(name)
  return event
}

async function expectProgress(events: AsyncGenerator<SseEvent>, containing: string): Promise<void> {
  const progress = await expectEvent(events, 'progress')
  const { message } = JSON.parse(progress.data) as { message: string }
  expect(message).toContain(containing)
}

async function expectError(events: AsyncGenerator<SseEvent>, containing: string): Promise<void> {
  const error = await expectEvent(events, 'error')
  const { message } = JSON.parse(error.data) as { message: string }
  expect(message).toContain(containing)
}

async function expectDoneAccount(
  events: AsyncGenerator<SseEvent>,
  expected: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const done = await expectEvent(events, 'done')
  const { account } = JSON.parse(done.data) as { account: Record<string, unknown> }
  expect(account).toMatchObject(expected)
  return account
}

async function expectPastePrompt(events: AsyncGenerator<SseEvent>): Promise<void> {
  await expectEvent(events, 'auth_url')
  await expectEvent(events, 'paste')
}

async function expectDelta(events: AsyncGenerator<SseEvent>, text: string): Promise<void> {
  const delta = await expectEvent(events, 'delta')
  expect(JSON.parse(delta.data)).toEqual({ text })
}

async function expectDoneText(
  events: AsyncGenerator<SseEvent>,
  text: string,
): Promise<Record<string, unknown>> {
  const done = await expectEvent(events, 'done')
  const data = JSON.parse(done.data) as Record<string, unknown>
  expect(data).toMatchObject({ text })
  return data
}

function expectSseOk(response: Response): void {
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toContain('text/event-stream')
}

async function expectSelect(
  events: AsyncGenerator<SseEvent>,
  options: { id: string; label: string }[],
): Promise<SseEvent> {
  const select = await expectEvent(events, 'select')
  const { options: actual } = JSON.parse(select.data) as {
    options: { id: string; label: string }[]
  }
  expect(actual.map((option) => ({ id: option.id, label: option.label }))).toEqual(options)
  return select
}

async function startLoginStream(
  app: AgentApp,
  provider?: string,
): Promise<{
  response: Response
  events: AsyncGenerator<SseEvent>
}> {
  const response = await app.request('http://127.0.0.1/auth/login', {
    method: 'POST',
    ...(provider === undefined
      ? {}
      : {
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ provider }),
        }),
  })
  return { response, events: readSse(response.body as ReadableStream<Uint8Array>) }
}

export {
  expectDelta,
  expectDoneAccount,
  expectDoneText,
  expectError,
  expectEvent,
  expectPastePrompt,
  expectProgress,
  expectSelect,
  expectSseOk,
  readSse,
  startLoginStream,
  type SseEvent,
}
