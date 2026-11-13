import { Button } from '@moko/ui/components/button'
import { Message, MessageContent, MessageGroup } from '@moko/ui/components/message'
import { Spinner } from '@moko/ui/components/spinner'
import { Textarea } from '@moko/ui/components/textarea'
import { createRoute } from '@tanstack/react-router'
import { useEffect, useReducer, useState } from 'react'

import { ClaudeAuthSection } from '../components/claude-auth-section'
import {
  getConversationState,
  retryChatTurn,
  sendChatMessage,
  subscribeConversation,
} from '../lib/chat-conversation'
import type { ConversationMessage } from '../lib/chat-conversation'
import { getClaudeAuthState, subscribeClaudeAuth } from '../lib/claude-auth'
import { Route as rootRoute } from './__root'

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: '/chat',
  component: Chat,
})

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
  useEffect(() => subscribeConversation(bump), [])
  const { messages, streaming, error } = getConversationState()
  const loggedIn = getClaudeAuthState().status === 'logged-in'
  return (
    <main className="container">
      <h1>Chat with Claude</h1>
      {loggedIn ? (
        <>
          <ConversationView messages={messages} streaming={streaming} />
          {error ? <ChatError message={error} onRetry={retryChatTurn} /> : undefined}
          <Composer disabled={streaming} onSubmit={sendChatMessage} />
        </>
      ) : (
        <ClaudeAuthSection />
      )}
    </main>
  )
}
