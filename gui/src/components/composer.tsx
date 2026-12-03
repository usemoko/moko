import { Button } from '@moko/ui/components/button'
import { Textarea } from '@moko/ui/components/textarea'
import { ArrowUp, Square, X } from 'lucide-react'
import { useRef } from 'react'
import type { KeyboardEvent, ReactNode, SyntheticEvent } from 'react'

export interface ComposerProps {
  value: string
  onChange: (value: string) => void
  onSubmit: (text: string) => void
  placeholder?: string
  disabledReason?: string
  streaming?: boolean
  onStop?: () => void
  attachment?: { label: string; text: string; onRemove: () => void }
  footerStart?: ReactNode
  footerEnd?: ReactNode
}

const MAX_HEIGHT = 240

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
      <Button type="button" size="icon-sm" aria-label="Stop" onClick={handleStop}>
        <Square size={16} strokeWidth={1.5} aria-hidden="true" />
      </Button>
    )
  }
  return (
    <Button type="submit" size="icon-sm" aria-label="Send" disabled={!canSend}>
      <ArrowUp size={16} strokeWidth={1.5} aria-hidden="true" />
    </Button>
  )
}

function useAutoGrow(onChange: (value: string) => void) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const handleChange = (event: { target: { value: string } }): void => {
    const el = ref.current
    if (el) {
      el.style.height = 'auto'
      el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`
    }
    onChange(event.target.value)
  }
  return { ref, handleChange }
}

function MessageInput({ props, submit }: { props: ComposerProps; submit: () => void }) {
  const { ref, handleChange } = useAutoGrow(props.onChange)
  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.nativeEvent.isComposing) {
      return
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      submit()
    } else if (event.key === 'Escape' && props.streaming) {
      props.onStop?.()
    }
  }
  return (
    <Textarea
      ref={ref}
      aria-label="Message"
      rows={1}
      value={props.value}
      disabled={Boolean(props.disabledReason)}
      placeholder={props.disabledReason || props.placeholder || 'Type a message…'}
      className="min-h-0 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
      onChange={handleChange}
      onKeyDown={handleKeyDown}
    />
  )
}

export function Composer(props: ComposerProps) {
  const { value, onSubmit, streaming = false } = props
  const canSend = !props.disabledReason && value.trim() !== ''

  const submit = (): void => {
    if (canSend && !streaming) {
      onSubmit(value.trim())
    }
  }

  const handleSubmit = (event: SyntheticEvent): void => {
    event.preventDefault()
    submit()
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-2 rounded-2xl border border-input bg-card p-2 focus-within:ring-2 focus-within:ring-ring/50"
    >
      {props.attachment && <AttachmentRow attachment={props.attachment} />}
      <MessageInput props={props} submit={submit} />
      <div className="flex items-center gap-2">
        {props.footerStart}
        <div className="flex-1" />
        {props.footerEnd}
        {!streaming && <span className="text-meta">Enter to send</span>}
        <ActionButton streaming={streaming} canSend={canSend} onStop={props.onStop} />
      </div>
    </form>
  )
}
