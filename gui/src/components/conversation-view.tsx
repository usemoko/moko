import type { ChatDoneGrounding, PathProposal } from '@moko/agent-contract'
import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { CopyButton } from '@moko/ui/components/copy-button'
import { Markdown } from '@moko/ui/components/markdown'
import { Message, MessageContent } from '@moko/ui/components/message'
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
} from '@moko/ui/components/message-scroller'
import { Popover, PopoverContent, PopoverTrigger } from '@moko/ui/components/popover'
import { Spinner } from '@moko/ui/components/spinner'
import { ArrowDown, FileCode, FileText, Info } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'

import type { ActiveModelSelection, ProviderAccount } from '../lib/agent-auth'
import { accountLabel, censorEmail, PROVIDER_LABELS } from '../lib/agent-auth'
import type { ChatMessage } from '../lib/chat'
import { useAppNavigation } from '../lib/navigation'
import { openExternal } from '../lib/open-external'
import type { FilingNotice } from '../lib/workspace'
import { contentColumn } from './app-shell'
import { AdaptationNoteView } from './chat/adaptation-note'
import { codeNoteChipProps } from './chat/code-note-chip'
import type { CodeNoteRefHandlers } from './chat/code-note-chip'
import { FiledCue } from './chat/filed-cue'
import { GeneratedPolicyCue } from './chat/generated-policy-cue'
import { NotedCue } from './chat/noted-cue'
import { PathProposalCue } from './chat/path-proposal-cue'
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
  if (grounding.kind === 'general-help' || grounding.sources.length === 0) {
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
  onNoteChosen?: () => unknown
  onOpenPolicy?: () => void
  onInspectAttempt?: (attemptId: string, ordinal: number) => void
  onResend?: (text: string) => void
  filing?: FilingNotice
  pathProposal?: { projectId: string; proposal: PathProposal }
  onSuggestPathChange?: () => void
  onOpenCodeVersion?: (codeVersionId: string) => void
  codeNoteRefs?: CodeNoteRefHandlers
}

function AssistantMeta({
  chatId,
  message,
  accounts,
  onOpenSource,
  onUndoNote,
  onNoteChosen,
  onOpenPolicy,
}: {
  chatId?: string
  message: Extract<ChatMessage, { role: 'assistant' }>
  accounts: ProviderAccount[]
  onOpenSource?: (source: CitedSource) => void
  onUndoNote?: (noteId: string) => unknown
  onNoteChosen?: () => unknown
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
          {...(onNoteChosen ? { onChosen: onNoteChosen } : {})}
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

function scrollBehavior(): ScrollBehavior {
  const reduced =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  return reduced ? 'auto' : 'smooth'
}

function useScrollbarGutter(chatId: string | undefined) {
  const viewportRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const viewport = viewportRef.current
    const root = document.documentElement
    if (!viewport) {
      return
    }
    const measure = (): void => {
      root.style.setProperty(
        '--conversation-gutter',
        `${viewport.offsetWidth - viewport.clientWidth}px`,
      )
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    observer?.observe(viewport)
    return () => {
      observer?.disconnect()
      root.style.removeProperty('--conversation-gutter')
    }
  }, [chatId])
  return viewportRef
}

const releaseIntents = ['wheel', 'touchmove', 'pointerdown'] as const

function OpenAtEnd({
  viewportRef,
  sent,
}: {
  viewportRef: RefObject<HTMLDivElement | null>
  sent: boolean
}) {
  const { scrollToEnd } = useMessageScroller()
  const [released, setReleased] = useState(false)

  useEffect(() => {
    const viewport = viewportRef.current
    const content = viewport?.firstElementChild
    if (released || sent || !viewport || !content || typeof ResizeObserver === 'undefined') {
      return
    }
    const release = (): void => setReleased(true)
    const observer = new ResizeObserver(() => scrollToEnd({ behavior: 'auto' }))
    observer.observe(viewport)
    observer.observe(content)
    for (const intent of releaseIntents) {
      viewport.addEventListener(intent, release, { passive: true })
    }
    document.addEventListener('keydown', release)
    return () => {
      observer.disconnect()
      for (const intent of releaseIntents) {
        viewport.removeEventListener(intent, release)
      }
      document.removeEventListener('keydown', release)
    }
  }, [released, sent, scrollToEnd, viewportRef])

  return null
}

type SentAttachment = NonNullable<Extract<ChatMessage, { role: 'user' }>['attachments']>[number]

function CodeVersionChip({
  attachment,
  onOpen,
}: {
  attachment: Extract<SentAttachment, { kind: 'code' }>
  onOpen?: (codeVersionId: string) => void
}) {
  const content = (
    <>
      <FileCode aria-hidden="true" />
      <span className="truncate">{attachment.name}</span>
      <span className="text-muted-foreground">· v{attachment.version}</span>
    </>
  )
  const className = 'h-7 max-w-full px-2.5 text-ui'
  if (attachment.codeVersionId === '') {
    return (
      <Badge
        variant="outline"
        className={`${className} text-muted-foreground`}
        aria-busy="true"
        title={`Saving v${attachment.version}…`}
      >
        {content}
      </Badge>
    )
  }
  if (onOpen === undefined) {
    return (
      <Badge variant="outline" className={className}>
        {content}
      </Badge>
    )
  }
  return (
    <Badge
      variant="outline"
      className={className}
      title={`Open ${attachment.name} as sent (v${attachment.version})`}
      render={<button type="button" />}
      onClick={() => onOpen(attachment.codeVersionId)}
    >
      {content}
    </Badge>
  )
}

function FileAttachmentCard({
  attachment,
}: {
  attachment: Exclude<SentAttachment, { kind: 'code' }>
}) {
  return (
    <span className="flex min-w-0 items-center gap-2 rounded-xl border bg-card px-3 py-2 text-ui">
      <FileText
        size={16}
        strokeWidth={1.5}
        aria-hidden="true"
        className="shrink-0 text-muted-foreground"
      />
      <span className="flex min-w-0 flex-col">
        <span className="truncate">{attachment.name}</span>
        <span className="text-meta text-muted-foreground">
          {attachment.kind === 'pdf' ? 'PDF' : 'Text'}
          {attachment.sourceId === undefined ? '' : ' · Saved to Sources'}
        </span>
      </span>
    </span>
  )
}

function SentAttachments({
  attachments,
  onOpenCodeVersion,
}: {
  attachments: Extract<ChatMessage, { role: 'user' }>['attachments']
  onOpenCodeVersion?: (codeVersionId: string) => void
}) {
  if (attachments === undefined || attachments.length === 0) return undefined
  return (
    <ul
      className="flex max-w-[85%] flex-wrap items-center justify-end gap-1.5 self-end"
      aria-label="Attachments"
    >
      {attachments.map((attachment) => (
        <li
          key={attachment.kind === 'code' ? attachment.codeVersionId : attachment.name}
          className="flex min-w-0"
        >
          {attachment.kind === 'code' ? (
            <CodeVersionChip
              attachment={attachment}
              {...(onOpenCodeVersion === undefined ? {} : { onOpen: onOpenCodeVersion })}
            />
          ) : (
            <FileAttachmentCard attachment={attachment} />
          )}
        </li>
      ))}
    </ul>
  )
}

function isEmptyReply(message: ChatMessage | undefined): boolean {
  return message?.role === 'assistant' && message.text.trim() === ''
}

function hiddenExchange(messages: ChatMessage[], index: number): boolean {
  const reply = messages[index]?.role === 'user' ? index + 1 : index
  return isEmptyReply(messages[reply]) && reply < messages.length - 1
}

function EmptyReply({
  prompt,
  onResend,
}: {
  prompt: ChatMessage | undefined
  onResend: ((text: string) => void) | undefined
}) {
  const resendable = prompt?.role === 'user' && onResend !== undefined
  return (
    <div className="flex flex-wrap items-center gap-3 text-ui text-muted-foreground">
      <span>This reply came back empty.</span>
      {resendable ? (
        <Button type="button" variant="secondary" size="sm" onClick={() => onResend(prompt.text)}>
          Send again
        </Button>
      ) : undefined}
    </div>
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
  onNoteChosen,
  onOpenPolicy,
  onInspectAttempt,
  onResend,
  filing,
  pathProposal,
  onSuggestPathChange,
  onOpenCodeVersion,
  codeNoteRefs,
}: ConversationViewProps) {
  const navigation = useAppNavigation()
  const markdownLinks = { navigate: navigation.path, openExternal }
  const wasStreaming = useRef(false)
  const viewportRef = useScrollbarGutter(chatId)
  const [opened, setOpened] = useState({ chatId, count: messages.length })
  if (opened.chatId !== chatId) {
    setOpened({ chatId, count: messages.length })
  }
  const [streamAnnouncement, setStreamAnnouncement] = useState('')

  useEffect(() => {
    if (streaming && !wasStreaming.current) setStreamAnnouncement('Assistant is responding')
    if (!streaming && wasStreaming.current) setStreamAnnouncement('Assistant response complete')
    wasStreaming.current = streaming
  }, [streaming])

  return (
    <MessageScrollerProvider key={chatId} scrollPreviousItemPeek={0}>
      <OpenAtEnd viewportRef={viewportRef} sent={streaming || messages.length !== opened.count} />
      <MessageScroller>
        <span aria-live="polite" className="sr-only">
          {streamAnnouncement}
        </span>
        <MessageScrollerViewport ref={viewportRef} className="[scrollbar-gutter:stable]">
          <MessageScrollerContent
            role="group"
            aria-label="Conversation"
            className={`${contentColumn} gap-5 py-8`}
          >
            {[
              ...messages.map((message, index) =>
                hiddenExchange(messages, index) ? undefined : (
                  <MessageScrollerItem
                    key={index}
                    messageId={String(index)}
                    scrollAnchor={message.role === 'user' && index >= opened.count}
                  >
                    <Message
                      align={message.role === 'user' ? 'end' : 'start'}
                      className={message.role === 'assistant' ? 'group/message' : undefined}
                    >
                      <MessageContent className="gap-2 text-body">
                        {message.role === 'user' ? (
                          <>
                            <SentAttachments
                              attachments={message.attachments}
                              {...(onOpenCodeVersion === undefined ? {} : { onOpenCodeVersion })}
                            />
                            {message.text.trim() === '' ? undefined : (
                              <p className="max-w-[85%] self-end rounded-2xl bg-muted px-4 py-3 whitespace-pre-wrap">
                                {message.text}
                              </p>
                            )}
                          </>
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
                            {message.text.trim() === '' ? (
                              <EmptyReply
                                prompt={
                                  index === messages.length - 1 && !streaming
                                    ? messages[index - 1]
                                    : undefined
                                }
                                onResend={onResend}
                              />
                            ) : (
                              <Markdown
                                text={message.text}
                                linkCallbacks={markdownLinks}
                                {...codeNoteChipProps(messages, index, codeNoteRefs)}
                              />
                            )}
                          </div>
                        )}
                        {message.role === 'assistant' && message.text.trim() !== '' ? (
                          <div className="max-w-full pt-1">
                            <AssistantMeta
                              chatId={chatId}
                              message={message}
                              accounts={accounts}
                              onOpenSource={onOpenSource}
                              onUndoNote={onUndoNote}
                              onNoteChosen={onNoteChosen}
                              onOpenPolicy={onOpenPolicy}
                            />
                          </div>
                        ) : undefined}
                      </MessageContent>
                    </Message>
                  </MessageScrollerItem>
                ),
              ),
              ...(streaming
                ? [
                    <MessageScrollerItem key={messages.length} messageId={String(messages.length)}>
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
                    </MessageScrollerItem>,
                  ]
                : []),
              ...(filing !== undefined && filing.chatId === chatId && !streaming
                ? [
                    <MessageScrollerItem key="filed" messageId="filed">
                      <FiledCue filing={filing} />
                    </MessageScrollerItem>,
                  ]
                : []),
              ...(pathProposal !== undefined && onSuggestPathChange !== undefined && !streaming
                ? [
                    <MessageScrollerItem key="path-proposal" messageId="path-proposal">
                      <PathProposalCue
                        projectId={pathProposal.projectId}
                        proposal={pathProposal.proposal}
                        onSuggestChange={onSuggestPathChange}
                      />
                    </MessageScrollerItem>,
                  ]
                : []),
            ]}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton
          aria-label="Jump to latest message"
          behavior={scrollBehavior()}
          className="inset-s-auto end-[max(1.5rem,calc((100%-64rem)/2+1.5rem))] translate-x-0 rounded-full shadow-sm rtl:translate-x-0"
        >
          <ArrowDown aria-hidden="true" />
        </MessageScrollerButton>
      </MessageScroller>
    </MessageScrollerProvider>
  )
}

export { ConversationView }
