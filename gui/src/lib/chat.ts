import { ChatEvent } from '@moko/agent-contract'
import type { ChatDetail, ChatMessage, ChatSummary } from '@moko/agent-contract'

import type { ActiveModelSelection } from './agent-auth/state'
import { agentClient, ensureOk, readJson, sidecarError } from './agent-client'
import { readSse } from './sse'
import type { SseEvent } from './sse'

/**
 * Chat client (spec #19, ticket #85): typed `hc` transport for sidecar-owned
 * chats. History lives in the learning store; the gui only streams one turn
 * as `{chatId, text}` and projects list/detail responses. The terminal
 * `done` event still carries the (provider, account, model) attribution.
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
interface ChatStreamHandle {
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
  chatId: string,
  text: string,
  handlers: ChatHandlers,
  signal: AbortSignal,
): Promise<void> {
  const response = await ensureOk(
    agentClient.chat.$post({ json: { chatId, text } }, { init: { signal } }),
  )
  await consumeChatStream(response.body, handlers)
}

async function runChatSafely(
  chatId: string,
  text: string,
  handlers: ChatHandlers,
  signal: AbortSignal,
): Promise<void> {
  try {
    await runChat(chatId, text, handlers, signal)
  } catch (error) {
    handlers.onError(chatErrorMessage(error))
  }
}

/**
 * Starts one chat turn: POSTs `{chatId, text}` to the sidecar and streams
 * the reply through the handlers. Failures arrive via `onError`; the
 * returned handle only aborts.
 *
 * @param {object} body - the chat id and new user text.
 * @param {string} body.chatId - the target chat UUID.
 * @param {string} body.text - non-blank user text for this turn.
 * @param {ChatHandlers} handlers - terminal and delta callbacks.
 * @returns {ChatStreamHandle} the abort handle.
 */
function streamChat(
  body: { chatId: string; text: string },
  handlers: ChatHandlers,
): ChatStreamHandle {
  const controller = new AbortController()
  void runChatSafely(body.chatId, body.text, handlers, controller.signal)
  return { abort: () => controller.abort() }
}

/** Lists Standalone chats from the sidecar learning store. */
async function listChats(): Promise<ChatSummary[]> {
  const body = await readJson(agentClient.chats.$get())
  return body.chats
}

/** Creates an empty Standalone chat; returns its summary. */
async function createChat(): Promise<ChatSummary> {
  return readJson(agentClient.chats.$post())
}

/** Loads one chat's summary and ordered messages, or throws on 404. */
async function getChat(chatId: string): Promise<ChatDetail> {
  const response = await agentClient.chats[':chatId'].$get({ param: { chatId } })
  if (response.status !== 200) {
    throw await sidecarError(response)
  }
  return response.json()
}

/** Deletes a chat and its messages; throws on 404. */
async function deleteChat(chatId: string): Promise<void> {
  await ensureOk(agentClient.chats[':chatId'].$delete({ param: { chatId } }))
}

export {
  createChat,
  deleteChat,
  getChat,
  listChats,
  streamChat,
  type ChatDetail,
  type ChatHandlers,
  type ChatMessage,
  type ChatStreamHandle,
  type ChatSummary,
}
