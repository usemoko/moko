import { ChatEvent } from '@moko/agent-contract'
import type { ChatMessage } from '@moko/agent-contract'

import type { ActiveModelSelection } from './agent-auth-state'
import { agentClient, ensureOk } from './agent-client'
import { readSse } from './sse'
import type { SseEvent } from './sse'

/**
 * Chat client (spec #19, spec #21 ticket #26, typed against the shared
 * contract in #31): streams the selected provider account's reply from the
 * sidecar's `POST /chat` endpoint through the typed `hc` client. The caller
 * owns the conversation history and resends it in full on every turn; this
 * module only transports one turn. The terminal `done` event carries the
 * (provider, account, model) attribution of the selection that produced the
 * reply.
 */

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

async function consumeChatStream(
  body: ReadableStream | null,
  handlers: ChatHandlers,
): Promise<void> {
  if (body === null) {
    handlers.onError('chat stream ended without a terminal event')
    return
  }
  for await (const event of readSse(body)) {
    if (handleChatEvent(event, handlers)) {
      return
    }
  }
  handlers.onError('chat stream ended without a terminal event')
}

// Dispatches one chat SSE frame to the turn's handlers; true once a
// terminal event (done/error) was handled. Frames that fail contract
// validation reject the stream at the parse, like malformed JSON did
// before the typed client.
function handleChatEvent(event: SseEvent, handlers: ChatHandlers): boolean {
  const decoded = ChatEvent.assert({ event: event.event, data: JSON.parse(event.data) })
  switch (decoded.event) {
    case 'delta':
      handlers.onDelta(decoded.data.text)
      return false
    case 'done':
      handlers.onDone(decoded.data.text, {
        provider: decoded.data.provider,
        account: decoded.data.account,
        model: decoded.data.model,
      })
      return true
    case 'error':
      handlers.onError(decoded.data.message)
      return true
    default: {
      const exhaustive: never = decoded
      throw new Error(`unknown chat event: ${JSON.stringify(exhaustive)}`)
    }
  }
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
  const response = await ensureOk(
    agentClient.chat.$post({ json: { messages } }, { init: { signal } }),
  )
  await consumeChatStream(response.body, handlers)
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
