import type { ChatDoneGrounding } from '@moko/agent-contract'
import { Message, MessageContent, MessageGroup } from '@moko/ui/components/message'
import { Spinner } from '@moko/ui/components/spinner'

import type { ActiveModelSelection, ProviderAccount } from '../lib/agent-auth'
import { accountLabel, PROVIDER_LABELS } from '../lib/agent-auth'
import type { ChatMessage } from '../lib/chat'

/**
 * Conversation rendering for the chat route (spec #19, tickets #85/#97): the
 * server-projected message list with attribution, optional grounding
 * citations / general-help label on each assistant message's own `grounding`,
 * and the streaming indicator. The gui never owns history — it only projects
 * sidecar messages plus a transient in-flight assistant stream.
 */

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
  const label = (
    account ? [provider, accountLabel(account), attribution.model] : [provider, attribution.model]
  ).join(' · ')
  return <span className="model-badge text-muted-foreground">{label}</span>
}

function sourceCitationLabel(source: { name: string; page?: number }): string {
  if (source.page !== undefined) {
    return `${source.name} · p. ${source.page}`
  }
  return source.name
}

/**
 * Grounding footer under one assistant reply: general-help label or
 * source/PDF-page citations from that message's `grounding`.
 */
function GroundingFooter({ grounding }: { grounding: ChatDoneGrounding }) {
  if (grounding.kind === 'general-help') {
    return (
      <p className="text-muted-foreground text-xs" aria-label="General help">
        General help — Project sources were not used for this reply.
      </p>
    )
  }
  if (grounding.sources.length === 0) {
    return undefined
  }
  return (
    <ul
      className="text-muted-foreground flex flex-col gap-0.5 text-xs"
      aria-label="Grounded sources"
    >
      {grounding.sources.map((source) => (
        <li key={`${source.sourceId}:${source.page ?? ''}:${source.name}`}>
          {sourceCitationLabel(source)}
        </li>
      ))}
    </ul>
  )
}

interface ConversationViewProps {
  messages: ChatMessage[]
  /** Accumulated assistant text for the in-flight turn (not yet on the server). */
  streamText: string | undefined
  streaming: boolean
  accounts: ProviderAccount[]
}

function ConversationView({ messages, streamText, streaming, accounts }: ConversationViewProps) {
  return (
    <MessageGroup role="group" aria-label="Conversation">
      {messages.map((message, index) => {
        const attribution =
          message.role === 'assistant'
            ? {
                provider: message.provider,
                account: message.account,
                model: message.model,
              }
            : undefined
        const grounding = message.role === 'assistant' ? message.grounding : undefined
        return (
          <Message
            key={`${message.role}-${message.createdAt}-${index}`}
            align={message.role === 'user' ? 'end' : 'start'}
          >
            {attribution ? (
              <AttributionBadge attribution={attribution} accounts={accounts} />
            ) : undefined}
            <MessageContent>{message.text}</MessageContent>
            {grounding ? <GroundingFooter grounding={grounding} /> : undefined}
          </Message>
        )
      })}
      {streaming ? (
        <Message align="start">
          <MessageContent aria-label="Assistant is typing">
            {streamText && streamText.length > 0 ? (
              streamText
            ) : (
              <>
                <Spinner /> Thinking…
              </>
            )}
          </MessageContent>
        </Message>
      ) : undefined}
    </MessageGroup>
  )
}

export { ConversationView }
