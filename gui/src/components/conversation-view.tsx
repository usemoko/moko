import { Message, MessageContent, MessageGroup } from '@moko/ui/components/message'
import { Spinner } from '@moko/ui/components/spinner'

import type { ActiveModelSelection, ProviderAccount } from '../lib/agent-auth'
import { accountLabel, PROVIDER_LABELS } from '../lib/agent-auth'
import type { ChatMessage } from '../lib/chat'

/**
 * Conversation rendering for the chat route (spec #19, ticket #85): the
 * server-projected message list with the (provider, account, model)
 * attribution badge on each assistant message and the streaming indicator.
 * The gui never owns history — it only projects sidecar messages plus a
 * transient in-flight assistant stream.
 */

/**
 * The (provider, account, model) badge on an assistant message: the
 * selection that produced the reply, kept per message across later
 * selection switches.
 *
 * @param {object} props - the badge props.
 * @param {ActiveModelSelection} props.attribution - the selection that
 *   produced the reply.
 * @param {ProviderAccount[]} props.accounts - the signed-in accounts.
 * @returns {React.JSX.Element} the badge.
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
        return (
          <Message
            key={`${message.role}-${message.createdAt}-${index}`}
            align={message.role === 'user' ? 'end' : 'start'}
          >
            {attribution ? (
              <AttributionBadge attribution={attribution} accounts={accounts} />
            ) : undefined}
            <MessageContent>{message.text}</MessageContent>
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
