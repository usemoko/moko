import type { ChatAttachmentUpload } from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import { Textarea } from '@moko/ui/components/textarea'
import { cn } from '@moko/ui/lib/utils'
import { ArrowUp, FileText, Paperclip, Plus, Square, X } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
import type { ReactNode, RefObject, SyntheticEvent } from 'react'

import { appendTranscript } from '../lib/voice/voice-input'
import type { VoiceIntent } from '../lib/voice/voice-input'
import { AttachTray } from './composer/attach-tray'
import { ComposerName } from './composer/composer-name'
import { studySkills, suggestionLabels } from './composer/composer-suggestions'
import type { ComposerCommand, ComposerSuggestion } from './composer/composer-suggestions'
import { readAttachments } from './composer/read-attachments'
import { SuggestionList } from './composer/suggestion-list'
import { useDockHeight, useSuggestions } from './composer/use-suggestions'
import { useTypeToFocus } from './composer/use-type-to-focus'
import { useVoiceInput } from './voice/use-voice-input'
import type { ComposerVoice } from './voice/use-voice-input'
import {
  MicButton,
  VoiceCapture,
  VoicePill,
  VoiceTray,
  hasVoiceTray,
  isCapturing,
} from './voice/voice-controls'

import './composer/composer.css'

export interface ComposerSources {
  items: { id: string; name: string; description: string }[]
  selected: string[]
  change: (ids: string[]) => void
  busy: boolean
  status?: { message: string; retry?: () => void }
}

export interface ComposerFiles {
  items: ChatAttachmentUpload[]
  change: (items: ChatAttachmentUpload[]) => void
}

export interface ComposerProps {
  value: string
  onChange: (value: string) => void
  onSubmit: (text: string) => void
  placeholder?: string
  disabledReason?: string
  streaming?: boolean
  onStop?: () => void
  attachment?: { label: string; text: string; onRemove: () => void }
  commands?: ComposerCommand[]
  sources?: ComposerSources
  files?: ComposerFiles
  footerStart?: ReactNode
  footerEnd?: ReactNode
  typeToFocus?: boolean
  inputRef?: RefObject<HTMLTextAreaElement | null>
}

function AttachmentRow({ attachment }: { attachment: NonNullable<ComposerProps['attachment']> }) {
  const handleRemove = (): void => attachment.onRemove()
  return (
    <div className="flex items-start gap-2 border-l-2 border-l-warning ps-2">
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-overline">{attachment.label}</span>
        <span className="line-clamp-2 text-ui">{attachment.text}</span>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Remove attachment"
        onClick={handleRemove}
      >
        <X size={16} strokeWidth={1.5} aria-hidden="true" />
      </Button>
    </div>
  )
}

function ActionButton({
  streaming,
  canSend,
  onStop,
}: {
  streaming: boolean
  canSend: boolean
  onStop?: () => void
}) {
  const handleStop = (): void => onStop?.()
  if (streaming) {
    return (
      <Button
        type="button"
        size="icon-lg"
        className="rounded-full"
        aria-label="Stop"
        onClick={handleStop}
      >
        <Square className="size-3.5 fill-current" aria-hidden="true" />
      </Button>
    )
  }
  return (
    <Button
      type="submit"
      size="icon-lg"
      className="rounded-full disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100"
      aria-label="Send"
      disabled={!canSend}
    >
      <ArrowUp className="size-5" strokeWidth={2} aria-hidden="true" />
    </Button>
  )
}

function SourceAttachments({ items, selected, change }: ComposerSources) {
  if (!selected.length) return null
  return (
    <ul
      className="flex max-h-14 flex-wrap gap-1 overflow-auto sm:max-h-20"
      aria-label="Project sources"
    >
      {selected.map((id) => {
        const name = items.find((source) => source.id === id)?.name ?? 'Project source'
        return (
          <li
            key={id}
            className="flex min-w-0 max-w-full items-center gap-1 rounded-md border bg-secondary ps-2 pe-0.5 text-xs"
          >
            <Paperclip size={13} className="shrink-0" aria-hidden="true" />
            <ComposerName name={name} />
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove ${name}`}
              onClick={() => change(selected.filter((sourceId) => sourceId !== id))}
            >
              <X aria-hidden="true" />
            </Button>
          </li>
        )
      })}
    </ul>
  )
}

function AttachButton({
  open,
  disabled,
  onToggle,
}: {
  open: boolean
  disabled: boolean
  onToggle: () => void
}) {
  return (
    <Button
      type="button"
      size="icon-lg"
      variant="ghost"
      className="rounded-full"
      aria-label="Attach files"
      aria-expanded={open}
      disabled={disabled}
      onClick={onToggle}
    >
      <Plus
        className="size-5 transition-transform data-open:rotate-45"
        data-open={open || undefined}
        strokeWidth={1.5}
        aria-hidden="true"
      />
    </Button>
  )
}

function FileChips({ files }: { files: ComposerFiles }) {
  if (files.items.length === 0) return null
  return (
    <ul className="flex max-h-20 flex-wrap gap-1 overflow-auto" aria-label="Attached files">
      {files.items.map((file) => (
        <li
          key={file.name}
          className="flex min-w-0 max-w-full items-center gap-1 rounded-md border bg-secondary ps-2 pe-0.5 text-xs"
        >
          <FileText size={13} className="shrink-0" aria-hidden="true" />
          <ComposerName name={file.name} />
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Remove ${file.name}`}
            onClick={() => files.change(files.items.filter((item) => item.name !== file.name))}
          >
            <X aria-hidden="true" />
          </Button>
        </li>
      ))}
    </ul>
  )
}

function useAttach(files: ComposerFiles | undefined) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const add = async (picked: File[]): Promise<void> => {
    if (!files) return
    setBusy(true)
    setError(undefined)
    try {
      const read = await readAttachments(picked)
      const names = new Set(read.map((file) => file.name))
      files.change([...files.items.filter((item) => !names.has(item.name)), ...read])
      setOpen(false)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not read those files.')
    } finally {
      setBusy(false)
    }
  }
  return {
    open,
    busy,
    error,
    toggle: () => {
      setError(undefined)
      setOpen((current) => !current)
    },
    close: () => setOpen(false),
    add: (picked: File[]) => void add(picked),
  }
}

function FeedbackTarget({
  children,
  container,
}: {
  children: ReactNode
  container: React.RefObject<HTMLDivElement | null>
}) {
  return (
    <div
      ref={container}
      className="dock-composer"
      onPointerDownCapture={(event) => {
        if (event.isPrimary && event.button === 0 && event.target instanceof Element) {
          event.target.closest('button[data-slot]')?.setAttribute('data-pointer-feedback', '')
        }
      }}
      onKeyDownCapture={(event) => {
        if (event.target instanceof Element) {
          event.target.closest('button[data-slot]')?.removeAttribute('data-pointer-feedback')
        }
      }}
    >
      {children}
    </div>
  )
}

function useComposer(props: ComposerProps) {
  const { value, onChange, sources, streaming = false } = props
  const attach = useAttach(props.files)
  const disabled = Boolean(props.disabledReason)
  const hasFiles = (props.files?.items.length ?? 0) > 0
  const canSend = !disabled && !attach.busy && (value.trim() !== '' || hasFiles)
  const submit = (): void => {
    if (canSend && !streaming) props.onSubmit(value.trim())
  }
  const suggestions = useSuggestions({
    value,
    enabled: !disabled,
    items: {
      '@': sources?.items
        .filter(({ id }) => !sources.selected.includes(id))
        .map((source): ComposerSuggestion => ({ kind: 'source', ...source })),
      $: studySkills,
      '/': props.commands?.map((command): ComposerSuggestion => ({
        kind: 'command',
        id: command.name,
        name: `/${command.name}`,
        description: command.description,
        run: command.run,
      })),
    },
    onChange,
    onSubmit: submit,
    onStop: streaming ? props.onStop : undefined,
    onSource: (id) => sources?.change([...sources.selected, id]),
  })
  useTypeToFocus(suggestions.input, Boolean(props.typeToFocus))
  const { input } = suggestions
  const { inputRef } = props
  const setInput = useCallback(
    (element: HTMLTextAreaElement | null) => {
      input.current = element
      if (inputRef !== undefined) inputRef.current = element
    },
    [input, inputRef],
  )
  const wrapper = useRef<HTMLDivElement>(null)
  useDockHeight(wrapper, Boolean(suggestions.menu))
  const handleSubmit = (event: SyntheticEvent): void => {
    event.preventDefault()
    submit()
  }
  const deliver = (text: string, intent: VoiceIntent): void => {
    const next = appendTranscript(value, text)
    if (intent === 'send' && !disabled && !streaming && !attach.busy) {
      props.onSubmit(next.trim())
      return
    }
    onChange(next)
    requestAnimationFrame(() => {
      const element = input.current
      element?.focus()
      element?.setSelectionRange(next.length, next.length)
    })
  }
  const voice = useVoiceInput({ deliver, enabled: !disabled })
  return { attach, disabled, canSend, suggestions, setInput, wrapper, handleSubmit, voice }
}

function ComposerActions({
  voice,
  streaming,
  canSend,
  disabled,
  onStop,
}: {
  voice: ComposerVoice | undefined
  streaming: boolean
  canSend: boolean
  disabled: boolean
  onStop?: () => void
}) {
  if (voice && isCapturing(voice.state)) {
    return (
      <VoicePill
        state={voice.state}
        sendDisabled={streaming || disabled}
        onStop={() => {
          if (voice.state.phase === 'recording') voice.stop('insert')
          else voice.toggle()
        }}
        onSend={() => voice.stop('send')}
      />
    )
  }
  return (
    <>
      {voice && <MicButton disabled={disabled} onToggle={voice.toggle} />}
      <ActionButton streaming={streaming} canSend={canSend} onStop={onStop} />
    </>
  )
}

export function Composer(props: ComposerProps) {
  const { value, sources, streaming = false } = props
  const { attach, disabled, canSend, suggestions, setInput, wrapper, handleSubmit, voice } =
    useComposer(props)
  const capturing = voice !== undefined && isCapturing(voice.state)
  const attachOpen = attach.open && !(voice && hasVoiceTray(voice.state))
  const { menu } = suggestions
  const helpId = `${suggestions.id}-help`
  const enterAction = menu ? 'dismiss results' : 'send'

  return (
    <FeedbackTarget container={wrapper}>
      <div className="relative">
        {voice && (
          <VoiceTray
            state={voice.state}
            onRetry={voice.retry}
            onDismiss={voice.dismiss}
            onCancel={voice.toggle}
          />
        )}
        {props.files ? (
          <AttachTray
            open={attachOpen}
            onClose={attach.close}
            onFiles={attach.add}
            busy={attach.busy}
            error={attach.error}
          />
        ) : undefined}
        <form
          ref={suggestions.form}
          onSubmit={handleSubmit}
          onBlur={suggestions.blur}
          className="relative z-10 grid grid-cols-[minmax(0,1fr)] gap-1 rounded-2xl border border-border bg-card p-2 shadow-sm focus-within:border-muted-foreground/60"
        >
          {props.attachment && <AttachmentRow attachment={props.attachment} />}
          {sources && <SourceAttachments {...sources} />}
          {props.files && <FileChips files={props.files} />}
          {props.disabledReason && (
            <output className="block px-2 pt-1 text-ui text-muted-foreground">
              {props.disabledReason}
            </output>
          )}
          {capturing && <VoiceCapture state={voice.state} readLevel={voice.readLevel} />}
          <Textarea
            ref={setInput}
            aria-label="Message"
            aria-describedby={disabled ? undefined : helpId}
            aria-autocomplete="list"
            aria-controls={menu ? suggestions.id : undefined}
            aria-activedescendant={suggestions.option}
            rows={2}
            value={value}
            disabled={disabled}
            placeholder={props.placeholder ?? 'Ask anything…'}
            className={cn(
              'composer-message-input min-h-14 resize-none border-0 bg-transparent px-2 text-base shadow-none focus-visible:ring-0 disabled:bg-transparent md:text-base dark:bg-transparent dark:disabled:bg-transparent',
              capturing && 'hidden',
            )}
            onFocus={suggestions.focus}
            onSelect={(event) => suggestions.updateSelection(event.currentTarget)}
            onChange={(event) => suggestions.updateValue(event.currentTarget)}
            onKeyDown={suggestions.handleKeyDown}
          />
          <div className="flex min-w-0 items-center gap-1.5">
            {props.files ? (
              <AttachButton open={attachOpen} disabled={disabled} onToggle={attach.toggle} />
            ) : undefined}
            {props.footerStart}
            <div className="min-w-0 flex-1" />
            {props.footerEnd}
            <ComposerActions
              voice={voice}
              streaming={streaming}
              canSend={canSend}
              disabled={disabled}
              onStop={props.onStop}
            />
          </div>
        </form>
      </div>
      <p id={helpId} className="sr-only">
        {streaming && !menu
          ? 'Escape to stop.'
          : `Enter to ${suggestions.option ? 'select' : enterAction}.`}
        Shift+Enter for a new line.
        {sources && ' Type @ for sources.'} Type $ for skills.
        {props.commands?.length ? ' Type / for commands.' : undefined}
      </p>
      {menu && (
        <div
          ref={suggestions.dock}
          className="composer-suggestion-dock"
          onBlur={suggestions.blur}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              suggestions.dismiss()
            }
          }}
        >
          <SuggestionList
            key={suggestions.key}
            id={suggestions.id}
            label={suggestionLabels[menu.kind]}
            status={menu.kind === '@' ? sources?.status : undefined}
            items={suggestions.matches}
            index={suggestions.index}
            reveal={suggestions.reveal}
            onHighlight={suggestions.onHighlight}
            onChoose={suggestions.choose}
          />
        </div>
      )}
    </FeedbackTarget>
  )
}
