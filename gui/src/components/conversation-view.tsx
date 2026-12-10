import type { ChatDoneGrounding } from '@moko/agent-contract'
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
import { ArrowDown, Info } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'

import type { ActiveModelSelection, ProviderAccount } from '../lib/agent-auth'
import { accountLabel, PROVIDER_LABELS } from '../lib/agent-auth'
import type { ChatMessage } from '../lib/chat'
import { useAppNavigation } from '../lib/navigation'
import { openExternal } from '../lib/open-external'
import type { FilingNotice } from '../lib/workspace'
import { contentColumn } from './app-shell'
import { AdaptationNoteView } from './chat/adaptation-note'
import { FiledCue } from './chat/filed-cue'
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
  onNoteChosen?: () => unknown
  onOpenPolicy?: () => void
  onInspectAttempt?: (attemptId: string, ordinal: number) => void
  filing?: FilingNotice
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
  filing,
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
              ...messages.map((message, index) => (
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
                            onNoteChosen={onNoteChosen}
                            onOpenPolicy={onOpenPolicy}
                          />
                        </div>
                      ) : undefined}
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>
              )),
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
