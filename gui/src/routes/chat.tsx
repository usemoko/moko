import { createRoute } from '@tanstack/react-router'
import { useEffect, useReducer } from 'react'

import { AgentAuthSection } from '../components/agent-auth-section'
import { AgentModelPicker } from '../components/agent-model-picker'
import { Composer } from '../components/chat-composer'
import { ConversationView } from '../components/conversation-view'
import { LearningWorkspacePrototype } from '../components/learning-workspace-prototype/learning-workspace-prototype'
import { useAgentAuthSnapshot } from '../components/use-agent-auth/snapshot'
import {
  getConversationState,
  retryChatTurn,
  sendChatMessage,
  subscribeConversation,
} from '../lib/chat/conversation'
import { Route as rootRoute } from './__root'

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  validateSearch: (search) =>
    ({
      __variant:
        search['__variant'] === 'conversation' ||
        search['__variant'] === 'companion' ||
        search['__variant'] === 'focus'
          ? search['__variant']
          : undefined,
      scenario:
        search.scenario === 'explanation' ||
        search.scenario === 'assisted' ||
        search.scenario === 'unfinished'
          ? search.scenario
          : undefined,
    }) as const,
  component: ChatPage,
})

function ChatPage() {
  const { __variant, scenario = 'explanation' } = Route.useSearch()
  if (import.meta.env.DEV && __variant) {
    return <LearningWorkspacePrototype variant={__variant} scenario={scenario} />
  }
  return <Chat />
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
  const auth = useAgentAuthSnapshot()
  const [, bump] = useReducer((count: number) => count + 1, 0)
  useEffect(() => subscribeConversation(bump), [])
  const { messages, streaming, error } = getConversationState()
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
