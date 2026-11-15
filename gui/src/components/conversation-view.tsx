import { Message, MessageContent, MessageGroup } from '@moko/ui/components/message'
import { Spinner } from '@moko/ui/components/spinner'

import type { ActiveModelSelection, ProviderAccount } from '../lib/agent-auth'
import { accountLabel, PROVIDER_LABELS } from '../lib/agent-auth'
import type { ConversationMessage } from '../lib/chat/conversation'

/**
 * Conversation rendering for the chat route (spec #19, spec #21 ticket #26):
 * the message list with the (provider, account, model) attribution badge on
 * each assistant message and the streaming indicator.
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

export { ConversationView }
