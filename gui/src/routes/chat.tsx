import { Button } from '@moko/ui/components/button'
import { Textarea } from '@moko/ui/components/textarea'
import { createRoute } from '@tanstack/react-router'
import { lazy, Suspense, useEffect, useReducer, useState } from 'react'

import { AgentAuthSection } from '../components/agent-auth-section'
import { AgentModelPicker } from '../components/agent-model-picker'
import { ConversationView } from '../components/conversation-view'
import { projectVariant } from '../components/project-prototype/project-variant-picker'
import { useAgentAuthSnapshot } from '../components/use-agent-auth/snapshot'
import { restoreAgentSession } from '../lib/agent-auth'
import {
  getConversationState,
  retryChatTurn,
  sendChatMessage,
  subscribeConversation,
} from '../lib/chat/conversation'
import { Route as rootRoute } from './__root'

const ProjectPrototype = import.meta.env.DEV
  ? lazy(() =>
      import('../components/project-prototype/project-prototype').then(({ ProjectPrototype }) => ({
        default: ProjectPrototype,
      })),
    )
  : null

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  validateSearch: (search) => ({ __variant: projectVariant(search['__variant']) }),
  component: ChatPage,
})

function ChatPage() {
  const { __variant } = Route.useSearch()
  const navigate = Route.useNavigate()
  return ProjectPrototype && __variant ? (
    <Suspense fallback={<p>Loading Project prototype…</p>}>
      <ProjectPrototype
        variant={__variant}
        onVariantChange={(variant) => {
          void navigate({ search: { __variant: variant }, replace: true, resetScroll: false })
        }}
      />
    </Suspense>
  ) : (
    <Chat />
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
  const auth = useAgentAuthSnapshot()
  useEffect(() => {
    void restoreAgentSession()
  }, [])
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
