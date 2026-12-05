import type { ChatDoneGrounding } from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import { CopyButton } from '@moko/ui/components/copy-button'
import { Markdown } from '@moko/ui/components/markdown'
import { Message, MessageContent, MessageGroup } from '@moko/ui/components/message'
import { Popover, PopoverContent, PopoverTrigger } from '@moko/ui/components/popover'
import { Spinner } from '@moko/ui/components/spinner'
import { Info } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import type { ActiveModelSelection, ProviderAccount } from '../lib/agent-auth'
import { accountLabel, PROVIDER_LABELS } from '../lib/agent-auth'
import type { ChatMessage } from '../lib/chat'
import { useAppNavigation } from '../lib/navigation'
import { openExternal } from '../lib/open-external'
import { AdaptationNoteView } from './chat/adaptation-note'
import { GeneratedPolicyCue } from './chat/generated-policy-cue'
import { NotedCue } from './chat/noted-cue'
import { CitationChip } from './citation-chip'

export interface CitedSource {
  sourceId: string
  name: string
  page?: number
}

function censorEmail(email: string): string {
  const separator = email.lastIndexOf('@')
  if (separator < 0) {
    return email
  }
  const localPart = email.slice(0, separator)
  const domain = email.slice(separator)
  const censoredLocalPart =
    localPart.length > 3
      ? `${localPart.slice(0, 2)}${'*'.repeat(localPart.length - 3)}${localPart.slice(-1)}`
      : localPart
  return `${censoredLocalPart}${domain}`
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
  const accountName = account
    ? account.email
      ? censorEmail(account.email)
      : accountLabel(account)
    : undefined
  const label = [attribution.model, provider, accountName].filter(Boolean).join(' · ')
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            aria-label={`Model details: ${label}`}
            className="cursor-pointer opacity-0 group-hover/message:opacity-100 focus-visible:opacity-100"
            size="icon-xs"
            variant="ghost"
          >
            <Info aria-hidden="true" />
          </Button>
        }
      />
      <PopoverContent className="w-fit max-w-xs" side="top">
        <p className="text-ui">{label}</p>
      </PopoverContent>
    </Popover>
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
  chatId?: string
  messages: ChatMessage[]
  streamText: string | undefined
  streaming: boolean
  accounts: ProviderAccount[]
  onOpenSource?: (source: CitedSource) => void
  onUndoNote?: (noteId: string) => unknown
  onOpenPolicy?: () => void
  onInspectAttempt?: (attemptId: string, ordinal: number) => void
}

function AssistantMeta({
  chatId,
  message,
  accounts,
  onOpenSource,
  onUndoNote,
  onOpenPolicy,
}: {
  chatId?: string
  message: Extract<ChatMessage, { role: 'assistant' }>
  accounts: ProviderAccount[]
  onOpenSource?: (source: CitedSource) => void
  onUndoNote?: (noteId: string) => unknown
  onOpenPolicy?: () => void
}) {
  return (
    <>
      {message.generatedPolicy === undefined ? undefined : (
        <GeneratedPolicyCue {...(onOpenPolicy ? { onOpenPolicy } : {})} />
      )}
      {message.notes?.map((note) => (
        <NotedCue
          key={note.id}
          chatId={chatId}
          note={note}
          {...(onUndoNote ? { onUndo: onUndoNote } : {})}
        />
      ))}
      {message.grounding ? (
        <GroundingFooter grounding={message.grounding} onOpenSource={onOpenSource} />
      ) : undefined}
      <div className="flex items-center gap-1">
        <CopyButton
          label="Copy message as Markdown"
          copiedLabel="Copied"
          className="cursor-pointer opacity-0 group-hover/message:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
          size="icon-xs"
          value={message.text}
          variant="ghost"
        />
        <AttributionLine
          attribution={{
            provider: message.provider,
            account: message.account,
            model: message.model,
          }}
          accounts={accounts}
        />
      </div>
    </>
  )
}

function ConversationView({
  chatId,
  messages,
  streamText,
  streaming,
  accounts,
  onOpenSource,
  onUndoNote,
  onOpenPolicy,
  onInspectAttempt,
}: ConversationViewProps) {
  const navigation = useAppNavigation()
  const markdownLinks = { navigate: navigation.path, openExternal }
  const wasStreaming = useRef(false)
  const [streamAnnouncement, setStreamAnnouncement] = useState('')

  useEffect(() => {
    if (streaming && !wasStreaming.current) setStreamAnnouncement('Assistant is responding')
    if (!streaming && wasStreaming.current) setStreamAnnouncement('Assistant response complete')
    wasStreaming.current = streaming
  }, [streaming])

  return (
    <MessageGroup className="gap-5" role="group" aria-label="Conversation">
      <span aria-live="polite" className="sr-only">
        {streamAnnouncement}
      </span>
      {messages.map((message, index) => (
        <Message
          key={`${message.role}-${message.createdAt}-${index}`}
          align={message.role === 'user' ? 'end' : 'start'}
          className={message.role === 'assistant' ? 'group/message' : undefined}
        >
          <MessageContent className="gap-2 text-body">
            {message.role === 'user' ? (
              <p className="max-w-[85%] self-end rounded-2xl bg-muted px-4 py-3 whitespace-pre-wrap">
                {message.text}
              </p>
            ) : (
              <div className="flex w-full flex-col gap-3 py-1">
                {message.adaptations?.map((note) => (
                  <AdaptationNoteView
                    key={note.id}
                    chatId={chatId}
                    note={note}
                    {...(onInspectAttempt ? { onInspectAttempt } : {})}
                  />
                ))}
                <Markdown text={message.text} linkCallbacks={markdownLinks} />
              </div>
            )}
            {message.role === 'assistant' ? (
              <div className="max-w-full pt-1">
                <AssistantMeta
                  chatId={chatId}
                  message={message}
                  accounts={accounts}
                  onOpenSource={onOpenSource}
                  onUndoNote={onUndoNote}
                  onOpenPolicy={onOpenPolicy}
                />
              </div>
            ) : undefined}
          </MessageContent>
        </Message>
      ))}
      {streaming ? (
        <Message align="start">
          <MessageContent aria-label="Assistant is typing">
            {streamText && streamText.length > 0 ? (
              <Markdown text={streamText} streaming linkCallbacks={markdownLinks} />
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
