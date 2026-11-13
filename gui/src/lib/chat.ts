import { request } from './agent-auth-sidecar'
import { readSse } from './sse'

/**
 * Chat client (spec #19): streams the signed-in provider's reply from the sidecar's
 * `POST /chat` endpoint. The caller owns the conversation history and
 * resends it in full on every turn; this module only transports one turn.
 */

/** One conversation message as exchanged with the sidecar. */
interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

/** UI callbacks for one streamed turn. */
interface ChatHandlers {
  /** Called with each assistant text delta as it arrives. */
  onDelta: (text: string) => void
  /** Terminal: the turn completed with the full reply text. */
  onDone: (text: string) => void
  /** Terminal: the turn failed (HTTP error, stream error, or abort). */
  onError: (message: string) => void
}

/** A handle on the in-flight turn. */
interface ChatRequest {
  /** Aborts the turn; the pending handlers' onError runs with the abort message. */
  abort: () => void
}

async function consumeChatStream(response: Response, handlers: ChatHandlers): Promise<void> {
  for await (const event of readSse(response.body as ReadableStream<Uint8Array>)) {
    const data = JSON.parse(event.data) as { text?: unknown; message?: unknown }
    if (event.event === 'delta' && typeof data.text === 'string') {
      handlers.onDelta(data.text)
    } else if (event.event === 'done' && typeof data.text === 'string') {
      handlers.onDone(data.text)
      return
    } else if (event.event === 'error') {
      handlers.onError(typeof data.message === 'string' ? data.message : 'unknown chat error')
      return
    }
  }
  handlers.onError('chat stream ended without a terminal event')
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
  controller: AbortController,
): Promise<void> {
  try {
    await runChat(messages, handlers, controller.signal)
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
  void runChatSafely(messages, handlers, controller)
  return { abort: () => controller.abort() }
}

export { streamChat, type ChatHandlers, type ChatMessage, type ChatRequest }
