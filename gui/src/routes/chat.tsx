import { Button } from '@moko/ui/components/button'
import { Message, MessageContent, MessageGroup } from '@moko/ui/components/message'
import { Spinner } from '@moko/ui/components/spinner'
import { Textarea } from '@moko/ui/components/textarea'
import { createRoute } from '@tanstack/react-router'
import { useEffect, useReducer, useState } from 'react'

import { AgentAuthSection } from '../components/agent-auth-section'
import { AgentModelPicker } from '../components/agent-model-picker'
import type { ActiveModelSelection, ProviderAccount } from '../lib/agent-auth'
import {
  accountLabel,
  getAgentAuthState,
  PROVIDER_LABELS,
  subscribeAgentAuth,
} from '../lib/agent-auth'
import {
  getConversationState,
  retryChatTurn,
  sendChatMessage,
  subscribeConversation,
} from '../lib/chat-conversation'
import type { ConversationMessage } from '../lib/chat-conversation'
import { Route as rootRoute } from './__root'

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: '/chat',
  component: Chat,
})

/**
 * The (provider, account, model) badge on an assistant message: the
 * selection that produced the reply, kept per message across later
 * selection switches.
 */
function AttributionBadge({
  attribution,
  accounts,
}: {
  attribution: ActiveModelSelection
  accounts: ProviderAccount[]
}) {
  const account = accounts.find((candidate) => candidate.key === attribution.account)
  const provider = PROVIDER_LABELS[attribution.provider] ?? attribution.provider
  const label = [provider, account ? accountLabel(account) : null, attribution.model]
    .filter((part) => part !== null)
    .join(' · ')
  return <span className="model-badge">{label}</span>
}

interface ConversationViewProps {
  messages: ConversationMessage[]
  streaming: boolean
  accounts: ProviderAccount[]
}

function ConversationView({ messages, streaming, accounts }: ConversationViewProps) {
  return (
    <MessageGroup aria-label="Conversation">
      {messages.map((message) => (
        <Message key={message.id} align={message.role === 'user' ? 'end' : 'start'}>
          {message.attribution ? (
            <AttributionBadge attribution={message.attribution} accounts={accounts} />
          ) : undefined}
          <MessageContent>{message.content}</MessageContent>
        </Message>
      ))}
      {streaming ? (
        <Message align="start">
          <MessageContent aria-label="Assistant is typing">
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
        aria-label="Message"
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
 * Chat route (spec #19, spec #21 ticket #26): an in-memory conversation
 * with the active model selection's provider account, streamed over the
 * sidecar's POST /chat SSE. Reachable at /chat but not linked from
 * navigation. Logged-out users get the provider account auth section
 * instead of the composer; logged-in users get the provider → account →
 * model picker, and each assistant message carries the badge of the
 * selection that produced it.
 *
 * @returns {React.JSX.Element} the chat page.
 */
function Chat() {
  const [, bump] = useReducer((count: number) => count + 1, 0)
  useEffect(() => subscribeAgentAuth(bump), [])
  useEffect(() => subscribeConversation(bump), [])
  const { messages, streaming, error } = getConversationState()
  const auth = getAgentAuthState()
  const loggedIn = auth.status === 'logged-in'
  return (
    <main className="container">
      <h1>Chat</h1>
      {loggedIn ? (
        <>
          <AgentModelPicker />
          <ConversationView messages={messages} streaming={streaming} accounts={auth.accounts} />
          {error ? <ChatError message={error} onRetry={retryChatTurn} /> : undefined}
          <Composer disabled={streaming || !auth.selection} onSubmit={sendChatMessage} />
        </>
      ) : (
        <AgentAuthSection />
      )}
    </main>
  )
}
