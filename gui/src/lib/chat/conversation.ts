import type { ActiveModelSelection } from '../agent-auth/state'
import { streamChat } from '../chat'
import type { ChatMessage, ChatRequest } from '../chat'

/**
 * In-memory conversation store (spec #19, spec #21 ticket #26): the /chat
 * route keeps the whole conversation in memory and resends it to the
 * sidecar on every turn. The sidecar request carries the history up to and
 * including the latest user message; the empty assistant placeholder is
 * local render state only and never crosses the wire. Each completed
 * assistant message records the (provider, account, model) selection that
 * produced it — the badge data — and resends its provider/model with the
 * history so the sidecar rebuilds prior turns faithfully. There is
 * deliberately no persistence.
 */

interface ConversationMessage {
  id: number
  role: 'user' | 'assistant'
  content: string
  /** The selection that produced this reply (assistant messages only). */
  attribution?: ActiveModelSelection
}

interface ConversationState {
  messages: ConversationMessage[]
  streaming: boolean
  error: string | undefined
}

let state: ConversationState = { messages: [], streaming: false, error: undefined }
let nextId = 0
let pendingUser = undefined as string | undefined
let request = undefined as ChatRequest | undefined

const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) {
    listener()
  }
}

function setState(patch: Partial<ConversationState>): void {
  state = { ...state, ...patch }
  emit()
}

/**
 * Subscribes to conversation state changes.
 *
 * @param {() => void} listener - called on every state change.
 * @returns {() => void} an unsubscribe function.
 */
function subscribeConversation(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * The current conversation state.
 *
 * @returns {ConversationState} the current state.
 */
function getConversationState(): ConversationState {
  return state
}

function appendDelta(id: number, delta: string): void {
  setState({
    messages: state.messages.map((m) => (m.id === id ? { ...m, content: m.content + delta } : m)),
  })
}

function setContent(id: number, content: string, attribution?: ActiveModelSelection): void {
  setState({
    messages: state.messages.map((m) =>
      m.id === id ? { ...m, content, ...(attribution ? { attribution } : {}) } : m,
    ),
  })
}

function dropLast(): void {
  setState({ messages: state.messages.slice(0, -1) })
}

// Streams one turn for the trailing (empty) assistant placeholder. The
// history sent to the sidecar is everything before it: up to and including
// the user message. Assistant messages carry their recorded provider/model
// attribution so the sidecar rebuilds each prior turn with the model that
// produced it.
function startTurn(assistantId: number): void {
  const history: ChatMessage[] = state.messages.slice(0, -1).map((message) =>
    message.role === 'assistant' && message.attribution
      ? {
          role: message.role,
          content: message.content,
          provider: message.attribution.provider,
          model: message.attribution.model,
        }
      : { role: message.role, content: message.content },
  )
  request = streamChat(history, {
    onDelta: (delta) => appendDelta(assistantId, delta),
    onDone: (reply, attribution) => {
      setContent(assistantId, reply, attribution)
      setState({ streaming: false })
    },
    onError: (message) => {
      dropLast()
      setState({ error: message, streaming: false })
    },
  })
}

/**
 * Sends a user message: appends it plus an empty assistant placeholder, then
 * streams the turn. A failed turn keeps the user message and drops only the
 * placeholder, so a later send or retry builds on the same conversation.
 *
 * @param {string} text - the user's message.
 * @returns {void}
 */
function sendChatMessage(text: string): void {
  request?.abort()
  setState({ error: undefined, streaming: true })
  pendingUser = text
  nextId += 2
  const messages: ConversationMessage[] = [
    ...state.messages,
    { id: nextId - 1, role: 'user', content: text },
    { id: nextId, role: 'assistant', content: '' },
  ]
  setState({ messages })
  startTurn(nextId)
}

/**
 * Retries the failed turn: re-appends only the assistant placeholder, so the
 * conversation and the resent history are identical to the original attempt.
 *
 * @returns {void}
 */
function retryChatTurn(): void {
  if (pendingUser === undefined) {
    return
  }
  request?.abort()
  setState({ error: undefined, streaming: true })
  nextId += 1
  setState({ messages: [...state.messages, { id: nextId, role: 'assistant', content: '' }] })
  startTurn(nextId)
}

export {
  getConversationState,
  retryChatTurn,
  sendChatMessage,
  subscribeConversation,
  type ConversationMessage,
  type ConversationState,
}
