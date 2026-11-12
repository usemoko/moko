/**
 * Incremental Server-Sent Events parser shared by the long-lived rotation
 * mirror and the login stream consumer.
 */

/** One parsed SSE frame. */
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

export { readSse, type SseEvent }
