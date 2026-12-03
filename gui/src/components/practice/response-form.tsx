import { Button } from '@moko/ui/components/button'
import { Kbd } from '@moko/ui/components/kbd'
import { Textarea } from '@moko/ui/components/textarea'
import { useId } from 'react'
import type { FormEvent, KeyboardEvent, RefObject } from 'react'

import { HelpMenu, MoreMenu } from './practice-menus'

interface ResponseFormProps {
  value: string
  error: string
  busy: boolean
  saved: boolean
  responseRef: RefObject<HTMLTextAreaElement | null>
  onChange: (value: string) => void
  onSubmit: () => void
  onHelp: () => void
  onReveal: () => void
  onSkip: () => void
}

export function ResponseForm(props: ResponseFormProps) {
  const { value, error, busy, saved, responseRef, onChange, onSubmit } = props
  const responseId = useId()
  const errorId = `${responseId}-error`

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    onSubmit()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      onSubmit()
    }
  }

  return (
    <form className="flex min-w-0 flex-col gap-3" onSubmit={handleSubmit}>
      <label htmlFor={responseId}>Your response and reasoning</label>
      <Textarea
        ref={responseRef}
        id={responseId}
        className="min-h-64 flex-1"
        value={value}
        readOnly={busy}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        placeholder="Explain your reasoning…"
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={handleKeyDown}
      />
      {error ? (
        <p id={errorId} role="alert">
          {error}
        </p>
      ) : undefined}
      {saved ? <p className="text-meta text-muted-foreground">Draft saved</p> : undefined}
      <div className="sticky bottom-0 flex items-center gap-2 bg-background py-3">
        <HelpMenu disabled={busy} onHelp={props.onHelp} />
        <MoreMenu disabled={busy} onReveal={props.onReveal} onSkip={props.onSkip} />
        <div className="flex-1" />
        <Button type="submit" disabled={busy}>
          Submit response
          <Kbd aria-hidden="true">⌘↵</Kbd>
        </Button>
      </div>
    </form>
  )
}
