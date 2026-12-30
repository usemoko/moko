import { Button } from '@moko/ui/components/button'
import { Kbd } from '@moko/ui/components/kbd'
import { Textarea } from '@moko/ui/components/textarea'
import { useId } from 'react'
import type { FormEvent, KeyboardEvent, ReactNode, RefObject } from 'react'

import { LANGUAGE_LABELS } from '../../lib/execution-setup'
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
  onGuess?: () => void
  language?: keyof typeof LANGUAGE_LABELS
  editor?: { label: string; node: ReactNode }
}

export function ResponseForm(props: ResponseFormProps) {
  const { value, error, busy, saved, responseRef, onChange, onSubmit, language, editor } = props
  const responseId = useId()
  const errorId = `${responseId}-error`

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    onSubmit()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      onSubmit()
    }
  }

  return (
    <form className="flex min-w-0 flex-col gap-3" onSubmit={handleSubmit}>
      {editor !== undefined ? (
        <div
          role="group"
          aria-labelledby={responseId}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className="flex min-w-0 flex-col gap-3"
          onKeyDown={handleKeyDown}
        >
          <p id={responseId}>{editor.label}</p>
          {editor.node}
        </div>
      ) : (
        <>
          <label htmlFor={responseId}>
            {language === undefined
              ? 'Your response and reasoning'
              : `Your ${LANGUAGE_LABELS[language]} program`}
          </label>
          <Textarea
            ref={responseRef}
            id={responseId}
            className={language === undefined ? 'min-h-64 flex-1' : 'min-h-64 flex-1 font-mono'}
            spellCheck={language === undefined ? undefined : false}
            value={value}
            readOnly={busy}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            placeholder={
              language === undefined ? 'Explain your reasoning…' : 'Read stdin, print the answer…'
            }
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={handleKeyDown}
          />
        </>
      )}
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
        {props.onGuess === undefined ? undefined : (
          <Button type="button" variant="ghost" disabled={busy} onClick={props.onGuess}>
            I guessed
          </Button>
        )}
        <Button type="submit" disabled={busy}>
          {language === undefined ? 'Submit response' : 'Submit and run tests'}
          <Kbd aria-hidden="true">⌘↵</Kbd>
        </Button>
      </div>
    </form>
  )
}
