import { Button } from '@moko/ui/components/button'
import { Message, MessageContent, MessageGroup } from '@moko/ui/components/message'
import { Spinner } from '@moko/ui/components/spinner'
import { Textarea } from '@moko/ui/components/textarea'
import { createRoute } from '@tanstack/react-router'
import { useEffect, useReducer, useState } from 'react'

import { ClaudeAuthSection } from '../components/claude-auth-section'
import { streamChat } from '../lib/chat'
import type { ChatRequest } from '../lib/chat'
import { getClaudeAuthState, subscribeClaudeAuth } from '../lib/claude-auth'
import { Route as rootRoute } from './__root'

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: '/chat',
  component: Chat,
})

interface ConversationMessage {
  id: number
  role: 'user' | 'assistant'
  content: string
}

interface ChatState {
  messages: ConversationMessage[]
  streaming: boolean
  error: string | undefined
}

/**
 * In-memory conversation store (spec #19): the /chat route keeps the whole
 * conversation in memory and resends it to the sidecar on every turn. There
 * is deliberately no persistence.
 */

let state: ChatState = { messages: [], streaming: false, error: undefined }
let nextId = 0
let pendingUser = undefined as string | undefined
let request = undefined as ChatRequest | undefined

const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) {
    listener()
  }
}

function setState(patch: Partial<ChatState>): void {
  state = { ...state, ...patch }
  emit()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getState(): ChatState {
  return state
}

function appendDelta(id: number, delta: string): void {
  setState({
    messages: state.messages.map((m) => (m.id === id ? { ...m, content: m.content + delta } : m)),
  })
}

function setContent(id: number, content: string): void {
  setState({ messages: state.messages.map((m) => (m.id === id ? { ...m, content } : m)) })
}

function dropLast(): void {
  setState({ messages: state.messages.slice(0, -1) })
}

function send(text: string): void {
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
  const history = messages.map(({ role, content }) => ({ role, content }))
  request = streamChat(history, {
    onDelta: (delta) => appendDelta(nextId, delta),
    onDone: (reply) => {
      setContent(nextId, reply)
      setState({ streaming: false })
    },
    onError: (message) => {
      dropLast()
      setState({ error: message, streaming: false })
    },
  })
}

function retry(): void {
  if (pendingUser !== undefined) {
    send(pendingUser)
  }
}

interface ConversationViewProps {
  messages: ConversationMessage[]
  streaming: boolean
}

function ConversationView({ messages, streaming }: ConversationViewProps) {
  return (
    <MessageGroup aria-label="Conversation">
      {messages.map((message) => (
        <Message key={message.id} align={message.role === 'user' ? 'end' : 'start'}>
          <MessageContent>{message.content}</MessageContent>
        </Message>
      ))}
      {streaming ? (
        <Message align="start">
          <MessageContent aria-label="Claude is typing">
            <Spinner /> Thinking…
          </MessageContent>
        </Message>
      ) : undefined}
    </MessageGroup>
  )
}

interface ChatErrorProps {
  message: string
  onRetry: () => void
}

function ChatError({ message, onRetry }: ChatErrorProps) {
  return (
    <p role="alert">
      {message}{' '}
      <button type="button" onClick={onRetry}>
        Retry
      </button>
    </p>
  )
}

interface ComposerProps {
  disabled: boolean
  onSubmit: (text: string) => void
}

function Composer({ disabled, onSubmit }: ComposerProps) {
  const [draft, setDraft] = useState('')
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        const text = draft.trim()
        if (text) {
          onSubmit(text)
          setDraft('')
        }
      }}
    >
      <Textarea
        aria-label="Message Claude"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
      <Button type="submit" disabled={disabled}>
        Send
      </Button>
    </form>
  )
}

/**
 * Chat route (spec #19): an in-memory conversation with Claude, streamed over
 * the sidecar's POST /chat SSE. Reachable at /chat but not linked from
 * navigation. Logged-out users get the Claude auth section instead of the
 * composer.
 *
 * @returns {React.JSX.Element} the chat page.
 */
function Chat() {
  const [, bump] = useReducer((count: number) => count + 1, 0)
  useEffect(() => subscribeClaudeAuth(bump), [])
  useEffect(() => subscribe(bump), [])
  const { messages, streaming, error } = getState()
  const loggedIn = getClaudeAuthState().status === 'logged-in'
  return (
    <main className="container">
      <h1>Chat with Claude</h1>
      {loggedIn ? (
        <>
          <ConversationView messages={messages} streaming={streaming} />
          {error ? <ChatError message={error} onRetry={retry} /> : undefined}
          <Composer disabled={streaming} onSubmit={send} />
        </>
      ) : (
        <ClaudeAuthSection />
      )}
    </main>
  )
}
