import { expect } from 'vite-plus/test'

import type { AgentApp } from '../src/index'

/**
 * Server-Sent Events seams for the agent auth tests: an incremental SSE
 * parser plus event-level assertions and stream openers, so each test stays
 * focused on the behavior it pins down.
 */

/** One parsed Server-Sent Events frame. */
interface SseEvent {
  event: string
  data: string
}

/**
 * Incremental SSE parser over a fetch-style Response body.
 *
 * @param {ReadableStream<Uint8Array>} body - the response body to parse.
 * @yields {SseEvent} each parsed SSE event, in arrival order.
 */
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

/**
 * Reads the next event from an SSE generator (the test fails if the stream
 * ends early).
 *
 * @param {AsyncGenerator<SseEvent>} events - the stream to read from.
 * @returns {Promise<SseEvent>} the next event.
 */
async function nextEvent(events: AsyncGenerator<SseEvent>): Promise<SseEvent> {
  const result = await events.next()
  return result.value as SseEvent
}

/**
 * Asserts the next event has the expected name and returns it.
 *
 * @param {AsyncGenerator<SseEvent>} events - the stream to read from.
 * @param {string} name - the expected SSE event name.
 * @returns {Promise<SseEvent>} the matched event.
 */
async function expectEvent(events: AsyncGenerator<SseEvent>, name: string): Promise<SseEvent> {
  const event = await nextEvent(events)
  expect(event.event).toBe(name)
  return event
}

/**
 * Asserts the next event is a `progress` event whose message contains the
 * given text.
 *
 * @param {AsyncGenerator<SseEvent>} events - the login stream to read from.
 * @param {string} containing - text the progress message must contain.
 * @returns {Promise<void>}
 */
async function expectProgress(events: AsyncGenerator<SseEvent>, containing: string): Promise<void> {
  const progress = await expectEvent(events, 'progress')
  const { message } = JSON.parse(progress.data) as { message: string }
  expect(message).toContain(containing)
}

/**
 * Asserts the next event is an `error` event whose message contains the given
 * text.
 *
 * @param {AsyncGenerator<SseEvent>} events - the login stream to read from.
 * @param {string} containing - text the error message must contain.
 * @returns {Promise<void>}
 */
async function expectError(events: AsyncGenerator<SseEvent>, containing: string): Promise<void> {
  const error = await expectEvent(events, 'error')
  const { message } = JSON.parse(error.data) as { message: string }
  expect(message).toContain(containing)
}

/**
 * Asserts the next event is a `done` event carrying a provider account that
 * matches the given shape (the terminal login success event).
 *
 * @param {AsyncGenerator<SseEvent>} events - the login stream to read from.
 * @param {Record<string, unknown>} expected - fields the account must match.
 * @returns {Promise<Record<string, unknown>>} the parsed account.
 */
async function expectDoneAccount(
  events: AsyncGenerator<SseEvent>,
  expected: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const done = await expectEvent(events, 'done')
  const { account } = JSON.parse(done.data) as { account: Record<string, unknown> }
  expect(account).toMatchObject(expected)
  return account
}

/**
 * Asserts the next two events are `auth_url` then `paste` (paste fallback
 * pending).
 *
 * @param {AsyncGenerator<SseEvent>} events - the login stream to read from.
 * @returns {Promise<void>}
 */
async function expectPastePrompt(events: AsyncGenerator<SseEvent>): Promise<void> {
  await expectEvent(events, 'auth_url')
  await expectEvent(events, 'paste')
}

/**
 * Asserts the next event is a `delta` event carrying exactly the given text.
 *
 * @param {AsyncGenerator<SseEvent>} events - the chat stream to read from.
 * @param {string} text - the expected delta text.
 * @returns {Promise<void>}
 */
async function expectDelta(events: AsyncGenerator<SseEvent>, text: string): Promise<void> {
  const delta = await expectEvent(events, 'delta')
  expect(JSON.parse(delta.data)).toEqual({ text })
}

/**
 * Asserts the next event is a terminal `done` event carrying the full reply
 * text, and returns the parsed event data (including the turn's
 * (provider, account, model) attribution).
 *
 * @param {AsyncGenerator<SseEvent>} events - the chat stream to read from.
 * @param {string} text - the expected full reply text.
 * @returns {Promise<Record<string, unknown>>} the parsed done payload.
 */
async function expectDoneText(
  events: AsyncGenerator<SseEvent>,
  text: string,
): Promise<Record<string, unknown>> {
  const done = await expectEvent(events, 'done')
  const data = JSON.parse(done.data) as Record<string, unknown>
  expect(data).toMatchObject({ text })
  return data
}

/**
 * Asserts a login/rotation response looks like an SSE stream.
 *
 * @param {Response} response - the route response to check.
 * @returns {void}
 */
function expectSseOk(response: Response): void {
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toContain('text/event-stream')
}

/**
 * Asserts the next event is a `select` event whose options match the given
 * {id, label} pairs (in order), and returns the parsed event.
 *
 * @param {AsyncGenerator<SseEvent>} events - the login stream to read from.
 * @param {{ id: string; label: string }[]} options - the expected options.
 * @returns {Promise<SseEvent>} the matched select event.
 */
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

/**
 * Opens the login SSE stream, optionally naming the provider to log in to
 * (default anthropic).
 *
 * @param {AgentApp} app - the in-process app.
 * @param {string} [provider] - the pi-ai provider id to log in to.
 * @returns {Promise<{ response: Response; events: AsyncGenerator<SseEvent> }>} the
 *   raw response plus its parsed event stream.
 */
async function startLoginStream(
  app: AgentApp,
  provider?: string,
): Promise<{
  response: Response
  events: AsyncGenerator<SseEvent>
}> {
  const response = await app.request('http://127.0.0.1/auth/login', {
    method: 'POST',
    ...(provider !== undefined
      ? {
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ provider }),
        }
      : {}),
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
