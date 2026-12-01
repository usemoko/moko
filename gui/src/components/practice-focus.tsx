import type { PracticeAction, PracticeProblem } from '@moko/agent-contract'
import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@moko/ui/components/card'
import { Textarea } from '@moko/ui/components/textarea'
import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent, RefObject } from 'react'

/**
 * Focus practice surface (ticket #87): controlled problem view for leave /
 * resume / reveal / submit. Parent owns server state; this holds the
 * in-progress draft and empty-submit recovery. Feedback stays in chat.
 */

interface PracticeFocusProps {
  problem: PracticeProblem | null
  busy: boolean
  onStart: () => void
  onAction: (problemId: string, action: PracticeAction) => Promise<void>
  onBack: () => void
}

const EMPTY_SUBMIT_MESSAGE = 'Write your reasoning before submitting.'

function statusLabel(status: PracticeProblem['status']): string {
  switch (status) {
    case 'active':
      return 'In progress'
    case 'left':
      return 'Left · draft saved'
    case 'revealed':
      return 'Solution shown'
    case 'submitted':
      return 'Submitted'
    default: {
      const exhaustive: never = status
      return exhaustive
    }
  }
}

function ResponseField({
  value,
  error,
  disabled,
  responseRef,
  onChange,
}: {
  value: string
  error: string
  disabled: boolean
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
        value={value}
        readOnly={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        placeholder="Explain your reasoning…"
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? (
        <p id={errorId} role="alert">
          {error}
        </p>
      ) : undefined}
    </>
  )
}

/**
 * Focus practice UI for one optional problem.
 *
 * @param {PracticeFocusProps} props - controlled problem and action callbacks.
 * @returns {React.JSX.Element} the Focus practice card.
 */
function PracticeFocus({ problem, busy, onStart, onAction, onBack }: PracticeFocusProps) {
  const titleId = useId()
  const responseRef = useRef<HTMLTextAreaElement>(null)
  const [draft, setDraft] = useState(problem?.draft ?? '')
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const problemId = problem?.id

  useEffect(() => {
    setDraft(problem?.draft ?? '')
    setError('')
    setActionError('')
  }, [problemId, problem?.draft, problem?.status])

  async function runAction(action: PracticeAction): Promise<void> {
    if (!problem || busy) {
      return
    }
    setActionError('')
    try {
      await onAction(problem.id, action)
    } catch (caught) {
      // Keep local draft on failure so leave/submit does not wipe work.
      setActionError(caught instanceof Error ? caught.message : String(caught))
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    if (!problem || problem.status !== 'active' || busy) {
      return
    }
    if (!draft.trim()) {
      setError(EMPTY_SUBMIT_MESSAGE)
      responseRef.current?.focus()
      return
    }
    setError('')
    void runAction({ action: 'submit', response: draft.trim() })
  }

  const left = problem?.status === 'left'
  const locked = problem?.status === 'revealed' || problem?.status === 'submitted'
  const showSolution = locked && problem !== null && typeof problem.solution === 'string'
  const title = problem === null ? 'Practice' : left ? 'Practice paused' : 'Practice problem'
  const description =
    problem === null
      ? 'Get a fresh problem when you are ready.'
      : left
        ? 'Your draft is saved. Resume when you want to continue.'
        : problem.status === 'active'
          ? 'Reasoning requested — solution stays hidden until you submit or reveal.'
          : problem.status === 'revealed'
            ? 'Solution revealed. This cannot count as an independent attempt.'
            : 'Attempt recorded.'

  return (
    <Card aria-labelledby={titleId} data-testid="practice-focus">
      <CardHeader>
        {problem !== null ? (
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={problem.status === 'submitted' || problem.attempt ? 'secondary' : 'outline'}
            >
              {problem.attempt ? 'Independent attempt' : statusLabel(problem.status)}
            </Badge>
          </div>
        ) : undefined}
        <CardTitle>
          <h2 id={titleId}>{title}</h2>
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        {actionError ? (
          <p role="alert" className="mb-2">
            {actionError}
          </p>
        ) : undefined}

        {problem === null ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy} onClick={onStart}>
              Start a problem
            </Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={onBack}>
              Back to chat
            </Button>
          </div>
        ) : left ? (
          // No statement/solution while left — resume restores protected content.
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={busy}
              onClick={() => {
                void runAction({ action: 'resume' })
              }}
            >
              Resume
            </Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={onBack}>
              Back to chat
            </Button>
          </div>
        ) : (
          <>
            <p className="practice-problem whitespace-pre-wrap">{problem.statement}</p>

            {showSolution ? (
              <section className="mt-4" aria-label="Solution">
                <h3>Solution</h3>
                <p className="whitespace-pre-wrap">{problem.solution}</p>
              </section>
            ) : undefined}

            {problem.status === 'active' ? (
              <form className="mt-4 space-y-3" onSubmit={handleSubmit}>
                <ResponseField
                  value={draft}
                  error={error}
                  disabled={busy}
                  responseRef={responseRef}
                  onChange={(value) => {
                    setDraft(value)
                    setError('')
                  }}
                />
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={busy}>
                    Submit response
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      void runAction({ action: 'reveal' })
                    }}
                  >
                    Reveal solution
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      void runAction({ action: 'leave', draft })
                    }}
                  >
                    Leave problem
                  </Button>
                </div>
              </form>
            ) : undefined}

            {locked ? (
              <div className="mt-4 flex flex-wrap gap-2">
                <Button type="button" disabled={busy} onClick={onStart}>
                  Try a fresh problem
                </Button>
                <Button type="button" variant="ghost" disabled={busy} onClick={onBack}>
                  Back to chat
                </Button>
              </div>
            ) : undefined}
          </>
        )}
      </CardContent>
    </Card>
  )
}

export { PracticeFocus }
export type { PracticeFocusProps }
