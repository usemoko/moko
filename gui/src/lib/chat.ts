import { request } from './agent-auth-sidecar'
import type { ActiveModelSelection } from './agent-auth-state'
import { readSse } from './sse'
import type { SseEvent } from './sse'

/**
 * Chat client (spec #19, spec #21 ticket #26): streams the selected
 * provider account's reply from the sidecar's `POST /chat` endpoint. The
 * caller owns the conversation history and resends it in full on every
 * turn; this module only transports one turn. The terminal `done` event
 * carries the (provider, account, model) attribution of the selection that
 * produced the reply.
 */

/** One conversation message as exchanged with the sidecar. */
interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  /** Assistant messages carry the producing turn's provider/model so the
   *  sidecar rebuilds the provider-side history faithfully. */
  provider?: string
  model?: string
}

/** UI callbacks for one streamed turn. */
interface ChatHandlers {
  /** Called with each assistant text delta as it arrives. */
  onDelta: (text: string) => void
  /** Terminal: the turn completed with the full reply text and the
   *  (provider, account, model) selection that produced it. */
  onDone: (text: string, attribution: ActiveModelSelection) => void
  /** Terminal: the turn failed (HTTP error, stream error, or abort). */
  onError: (message: string) => void
}

/** A handle on the in-flight turn. */
interface ChatRequest {
  /** Aborts the turn; the pending handlers' onError runs with the abort message. */
  abort: () => void
}

/** The done event's attribution payload. */
interface DoneAttribution {
  provider?: unknown
  account?: unknown
  model?: unknown
}

// The done event's attribution triple; undefined unless all three fields
// are present as strings.
function doneAttribution(data: DoneAttribution): ActiveModelSelection | undefined {
  if (
    typeof data.provider === 'string' &&
    typeof data.account === 'string' &&
    typeof data.model === 'string'
  ) {
    return { provider: data.provider, account: data.account, model: data.model }
  }
  return undefined
}

async function consumeChatStream(response: Response, handlers: ChatHandlers): Promise<void> {
  for await (const event of readSse(response.body as ReadableStream<Uint8Array>)) {
    if (handleChatEvent(event, handlers)) {
      return
    }
  }
  handlers.onError('chat stream ended without a terminal event')
}

/** One chat SSE event's parsed data frame. */
interface ChatEventData {
  text?: unknown
  message?: unknown
  provider?: unknown
  account?: unknown
  model?: unknown
}

function handleDeltaEvent(data: ChatEventData, handlers: ChatHandlers): boolean {
  if (typeof data.text !== 'string') {
    return false
  }
  handlers.onDelta(data.text)
  return false
}

function handleDoneEvent(data: ChatEventData, handlers: ChatHandlers): boolean {
  if (typeof data.text !== 'string') {
    return false
  }
  const attribution = doneAttribution(data)
  if (attribution) {
    handlers.onDone(data.text, attribution)
  } else {
    handlers.onError('chat stream ended without attribution')
  }
  return true
}

function handleErrorEvent(data: ChatEventData, handlers: ChatHandlers): void {
  handlers.onError(typeof data.message === 'string' ? data.message : 'unknown chat error')
}

// Dispatches one chat SSE event to the turn's handlers; true once a
// terminal event (done/error) was handled. Malformed JSON frames reject
// the stream at the parse, like before the split.
function handleChatEvent(event: SseEvent, handlers: ChatHandlers): boolean {
  const data = JSON.parse(event.data) as ChatEventData
  if (event.event === 'delta') {
    return handleDeltaEvent(data, handlers)
  }
  if (event.event === 'done') {
    return handleDoneEvent(data, handlers)
  }
  if (event.event === 'error') {
    handleErrorEvent(data, handlers)
    return true
  }
  return false
}

function chatErrorMessage(error: unknown): string {
  if (error instanceof Error && error.name === 'AbortError') {
    return 'Chat request aborted'
  }
  return error instanceof Error ? error.message : String(error)
}

async function runChat(
  messages: ChatMessage[],
  handlers: ChatHandlers,
  signal: AbortSignal,
): Promise<void> {
  const response = await request('/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages }),
    signal,
  })
  await consumeChatStream(response, handlers)
}

async function runChatSafely(
  messages: ChatMessage[],
  handlers: ChatHandlers,
  signal: AbortSignal,
): Promise<void> {
  try {
    await runChat(messages, handlers, signal)
  } catch (error) {
    handlers.onError(chatErrorMessage(error))
  }
}

/**
 * Starts one chat turn: POSTs the full conversation to the sidecar and
 * streams the reply through the handlers. Failures arrive via `onError`;
 * the returned handle only aborts.
 *
 * @param {ChatMessage[]} messages - the full conversation, caller-owned.
 * @param {ChatHandlers} handlers - terminal and delta callbacks.
 * @returns {ChatRequest} the abort handle.
 */
function streamChat(messages: ChatMessage[], handlers: ChatHandlers): ChatRequest {
  const controller = new AbortController()
  void runChatSafely(messages, handlers, controller.signal)
  return { abort: () => controller.abort() }
}

export { streamChat, type ChatHandlers, type ChatMessage, type ChatRequest }
