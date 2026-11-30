import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@moko/ui/components/card'
import { Textarea } from '@moko/ui/components/textarea'
import { useId, useRef, useState } from 'react'
import type { ComponentProps, RefObject } from 'react'

import { attemptLabel, FEEDBACK, HINT, PROBLEM, SOLUTION } from './prototype-model'
import type { LearningVariantProps } from './prototype-model'
import { ModelContinuityNotice } from './workspace-chrome'

interface SessionProps {
  session: LearningVariantProps
}
interface EditorProps extends SessionProps {
  focused?: boolean
}

function PracticeStatus({ session }: SessionProps) {
  const { practice } = session
  return (
    <div className="practice-kicker">
      <Badge variant={practice.assisted ? 'secondary' : 'outline'}>{attemptLabel(practice)}</Badge>
      <span>{practice.solutionVisible ? 'Solution shown' : 'Solution hidden'}</span>
    </div>
  )
}

function HelpSections({ session }: SessionProps) {
  const { practice } = session
  return (
    <>
      {practice.hintVisible ? (
        <section className="practice-help" aria-label="Hint">
          <h3>Hint · Replica lag</h3>
          <p>{HINT}</p>
        </section>
      ) : undefined}
      {practice.solutionVisible ? (
        <section className="practice-help" aria-label="Solution">
          <h3>Solution</h3>
          <p>{SOLUTION}</p>
        </section>
      ) : undefined}
    </>
  )
}

function PracticeActions({ session, focused = false }: EditorProps) {
  const { practice, onStartFresh, onLeave, onGetHelp, onReveal } = session
  const locked = practice.submitted || practice.solutionVisible
  if (locked) {
    return (
      <div className="practice-actions">
        <Button type="button" onClick={onStartFresh}>
          Try a fresh problem
        </Button>
        {focused ? undefined : (
          <Button type="button" variant="ghost" onClick={onLeave}>
            Leave problem
          </Button>
        )}
      </div>
    )
  }
  return (
    <div className="practice-actions">
      <Button type="submit">Submit response</Button>
      {practice.hintVisible ? undefined : (
        <Button type="button" variant="outline" onClick={onGetHelp}>
          Get a hint
        </Button>
      )}
      <Button type="button" variant="outline" onClick={onReveal}>
        Reveal solution
      </Button>
      {focused ? undefined : (
        <Button type="button" variant="ghost" onClick={onLeave}>
          Leave problem
        </Button>
      )}
    </div>
  )
}

function ResponseField({
  value,
  locked,
  error,
  responseRef,
  onChange,
}: {
  value: string
  locked: boolean
  error: string
  responseRef: RefObject<HTMLTextAreaElement | null>
  onChange: (value: string) => void
}) {
  const responseId = useId()
  const errorId = `${responseId}-error`
  return (
    <>
      <label htmlFor={responseId}>Your response and reasoning</label>
      <Textarea
        ref={responseRef}
        id={responseId}
        className="practice-response"
        value={value}
        readOnly={locked}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        placeholder="Explain what each replica can return, and name your assumptions…"
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? (
        <p className="prototype-error" id={errorId} role="alert">
          {error}
        </p>
      ) : undefined}
    </>
  )
}

function PracticeForm({ session, focused }: EditorProps) {
  const [error, setError] = useState('')
  const responseRef = useRef<HTMLTextAreaElement>(null)
  const { practice, onSubmit, onDraftChange } = session
  const locked = practice.submitted || practice.solutionVisible
  const submit: ComponentProps<'form'>['onSubmit'] = (event) => {
    event.preventDefault()
    if (!practice.draft.trim()) {
      setError('Write your reasoning before submitting. You can ask for a hint instead.')
      responseRef.current?.focus()
      return
    }
    setError('')
    onSubmit()
  }
  return (
    <form className="practice-form" onSubmit={submit}>
      <ResponseField
        value={practice.draft}
        locked={locked}
        error={error}
        responseRef={responseRef}
        onChange={(value) => {
          onDraftChange(value)
          setError('')
        }}
      />
      <PracticeActions session={session} focused={focused} />
    </form>
  )
}

function PracticeFeedback({ session }: SessionProps) {
  const { practice } = session
  return (
    <section className="practice-feedback" aria-label="Feedback on your reasoning">
      <Badge variant="secondary">{attemptLabel(practice)}</Badge>
      <h3>Feedback on your reasoning</h3>
      <p>
        {FEEDBACK}{' '}
        {practice.assisted
          ? 'Because you used the replica-lag hint, this response counts as assisted.'
          : 'You submitted before receiving a solution hint, so this response counts as independent.'}
      </p>
    </section>
  )
}

function PracticeEditor({ session, focused = false }: EditorProps) {
  const titleId = useId()
  return (
    <Card
      className={focused ? 'practice-editor practice-editor-focused' : 'practice-editor'}
      aria-labelledby={titleId}
    >
      <CardHeader>
        <PracticeStatus session={session} />
        <CardTitle>
          <h2 id={titleId}>Stale reads across replicas</h2>
        </CardTitle>
        <CardDescription>Fresh problem · Reasoning requested, not just yes or no</CardDescription>
      </CardHeader>
      <CardContent className="practice-content">
        <p className="practice-problem">{PROBLEM}</p>
        {session.modelSwitched ? <ModelContinuityNotice /> : undefined}
        <HelpSections session={session} />
        <PracticeForm session={session} focused={focused} />
        {session.practice.submitted ? <PracticeFeedback session={session} /> : undefined}
      </CardContent>
    </Card>
  )
}

export { PracticeEditor }
