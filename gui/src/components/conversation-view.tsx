import type { ChatDoneGrounding } from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import { Message, MessageContent, MessageGroup } from '@moko/ui/components/message'
import { Spinner } from '@moko/ui/components/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@moko/ui/components/tooltip'
import { Info } from 'lucide-react'

import type { ActiveModelSelection, ProviderAccount } from '../lib/agent-auth'
import { accountLabel, PROVIDER_LABELS } from '../lib/agent-auth'
import type { ChatMessage } from '../lib/chat'
import { CitationChip } from './citation-chip'

export interface CitedSource {
  sourceId: string
  name: string
  page?: number
}

function AttributionLine({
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
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            aria-label={`Model details: ${label}`}
            className="opacity-0 group-hover/message:opacity-100 focus-visible:opacity-100"
            size="icon-xs"
            variant="ghost"
          >
            <Info aria-hidden="true" />
          </Button>
        }
      />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

function GroundingFooter({
  grounding,
  onOpenSource,
}: {
  grounding: ChatDoneGrounding
  onOpenSource?: (source: CitedSource) => void
}) {
  if (grounding.kind === 'general-help') {
    return (
      <p className="text-meta" aria-label="General help">
        General help — Project sources were not used for this reply.
      </p>
    )
  }
  if (grounding.sources.length === 0) {
    return undefined
  }
  return (
    <ul className="flex flex-wrap gap-1" aria-label="Grounded sources">
      {grounding.sources.map((source) => {
        const handleOpen = onOpenSource ? (): void => onOpenSource(source) : undefined
        return (
          <li key={`${source.sourceId}:${source.page ?? ''}:${source.name}`}>
            <CitationChip name={source.name} page={source.page} onOpen={handleOpen} />
          </li>
        )
      })}
    </ul>
  )
}

interface ConversationViewProps {
  messages: ChatMessage[]
  streamText: string | undefined
  streaming: boolean
  accounts: ProviderAccount[]
  onOpenSource?: (source: CitedSource) => void
}

function AssistantMeta({
  message,
  accounts,
  onOpenSource,
}: {
  message: Extract<ChatMessage, { role: 'assistant' }>
  accounts: ProviderAccount[]
  onOpenSource?: (source: CitedSource) => void
}) {
  return (
    <>
      {message.grounding ? (
        <GroundingFooter grounding={message.grounding} onOpenSource={onOpenSource} />
      ) : undefined}
      <AttributionLine
        attribution={{
          provider: message.provider,
          account: message.account,
          model: message.model,
        }}
        accounts={accounts}
      />
    </>
  )
}

function ConversationView({
  messages,
  streamText,
  streaming,
  accounts,
  onOpenSource,
}: ConversationViewProps) {
  return (
    <MessageGroup className="gap-5" role="group" aria-label="Conversation">
      {messages.map((message, index) => (
        <Message
          key={`${message.role}-${message.createdAt}-${index}`}
          align={message.role === 'user' ? 'end' : 'start'}
        >
          <MessageContent className="gap-2 text-body">
            <p
              className={
                message.role === 'user'
                  ? 'max-w-[85%] self-end rounded-2xl bg-muted px-4 py-3 whitespace-pre-wrap'
                  : 'max-w-full self-start py-1 whitespace-pre-wrap'
              }
            >
              {message.text}
            </p>
            {message.role === 'assistant' ? (
              <div className="max-w-full pt-1">
                <AssistantMeta message={message} accounts={accounts} onOpenSource={onOpenSource} />
              </div>
            ) : undefined}
          </MessageContent>
        </Message>
      ))}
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
