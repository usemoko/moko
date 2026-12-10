import type { PracticeAction, PracticeProblem } from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import { useEffect, useRef, useState } from 'react'

import {
  FORMAT_PROMPTS,
  formatEditor,
  initialDraft,
  WorkedExample,
} from './practice/practice-formats'
import { PracticeHeader } from './practice/practice-header'
import { FeedbackPane, ProblemSection, SolutionSection } from './practice/practice-sections'
import { IdleState, PausedState, SkippedState } from './practice/practice-states'
import type { PracticeActionHandler } from './practice/practice-status'
import { ResponseForm } from './practice/response-form'
import { RevealDialog } from './practice/reveal-dialog'
import { TestResultsPanel, VisibleTests } from './practice/test-results'
import { useAutosave } from './practice/use-autosave'
import { useEscapeKey } from './practice/use-escape-key'

interface PracticeFocusProps {
  problem: PracticeProblem | null
  busy: boolean
  crumbs?: { label: string; onClick?: () => void }[]
  onStart: () => void
  onAction: PracticeActionHandler
  onBack: () => void
  testRuns?: PracticeTestControls
}

interface PracticeTestControls {
  running: boolean
  setupComplete: boolean
  onRun: () => void
  onSetup: () => void
  onFeedback: () => void
}

const EMPTY_SUBMIT_MESSAGE = 'Write your reasoning before submitting.'

function useDraftState(problem: PracticeProblem | null) {
  const startDraft = initialDraft(problem?.format, problem?.draft ?? '')
  const [draft, setDraft] = useState(startDraft)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')

  useEffect(() => {
    setDraft(startDraft)
    setError('')
    setActionError('')
  }, [problem?.id, startDraft, problem?.status])

  return { draft, setDraft, error, setError, actionError, setActionError }
}

function usePracticeFocus({ problem, busy, onAction, onBack }: PracticeFocusProps) {
  const responseRef = useRef<HTMLTextAreaElement>(null)
  const { draft, setDraft, error, setError, actionError, setActionError } = useDraftState(problem)
  const [revealOpen, setRevealOpen] = useState(false)
  const active = problem?.status === 'active'
  const saved = useAutosave(problem?.id, active, draft, problem?.draft ?? '', onAction)

  const runAction = async (action: PracticeAction): Promise<void> => {
    if (!problem || busy) {
      return
    }
    setActionError('')
    try {
      await onAction(problem.id, action)
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : String(caught))
    }
  }

  const handleSubmit = (): void => {
    if (!active || busy) {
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

  const handleExit = (): void => {
    if (active) {
      void runAction({ action: 'leave', draft })
    } else {
      onBack()
    }
  }

  const handleChange = (value: string): void => {
    setDraft(value)
    setError('')
  }

  const handleRevealStep = (action: PracticeAction): void => {
    setRevealOpen(false)
    void runAction(action)
  }

  useEscapeKey(active, handleExit)

  return {
    responseRef,
    draft,
    error,
    actionError,
    saved,
    revealOpen,
    setRevealOpen,
    runAction,
    handleSubmit,
    handleExit,
    handleChange,
    handleRevealStep,
  }
}

type FocusState = ReturnType<typeof usePracticeFocus>

interface ProblemLayoutProps {
  problem: PracticeProblem
  busy: boolean
  state: FocusState
  onStart: () => void
  onBack: () => void
  testRuns: PracticeTestControls | undefined
}

function ProblemLayout({ problem, busy, state, onStart, onBack, testRuns }: ProblemLayoutProps) {
  const { runAction } = state
  const tests = problem.tests
  const format = problem.format
  const editor = formatEditor(format, {
    value: state.draft,
    disabled: busy,
    onChange: state.handleChange,
  })
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div>
        <ProblemSection problem={problem} />
        {format?.kind === 'worked_example' ? <WorkedExample format={format} /> : undefined}
        {tests !== undefined ? <VisibleTests tests={tests} /> : undefined}
        {problem.status !== 'active' && typeof problem.solution === 'string' ? (
          <SolutionSection solution={problem.solution} />
        ) : undefined}
        {problem.status === 'submitted' && problem.solution === undefined ? (
          <div className="mt-4 flex flex-col gap-2">
            <p className="text-meta text-muted-foreground">
              The prepared solution appears with feedback. Your attempt is already saved, so looking
              now doesn&apos;t change it.
            </p>
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => state.handleRevealStep({ action: 'reveal' })}
              >
                Show solution now
              </Button>
            </div>
          </div>
        ) : undefined}
      </div>
      {problem.status === 'active' ? (
        <ResponseForm
          value={state.draft}
          error={state.error}
          busy={busy}
          saved={state.saved}
          {...(tests !== undefined ? { language: tests.language } : {})}
          {...(editor !== undefined && (format?.kind === 'parsons' || format?.kind === 'completion')
            ? { editor: { label: FORMAT_PROMPTS[format.kind], node: editor } }
            : {})}
          responseRef={state.responseRef}
          onChange={state.handleChange}
          onSubmit={state.handleSubmit}
          onHelp={() => void runAction({ action: 'save-draft', draft: state.draft })}
          onReveal={() => state.setRevealOpen(true)}
          onSkip={() => void runAction({ action: 'skip' })}
        />
      ) : (
        <div className="flex min-w-0 flex-col gap-6">
          {tests !== undefined && testRuns !== undefined && problem.status === 'submitted' ? (
            <TestResultsPanel
              tests={tests}
              running={testRuns.running}
              setupComplete={testRuns.setupComplete}
              canRequestFeedback={problem.attempt?.feedback === undefined}
              onRun={testRuns.onRun}
              onSetup={testRuns.onSetup}
              onFeedback={testRuns.onFeedback}
            />
          ) : undefined}
          <FeedbackPane problem={problem} busy={busy} onStart={onStart} onBack={onBack} />
        </div>
      )}
    </div>
  )
}

function PracticeFocus(props: PracticeFocusProps) {
  const { problem, busy, crumbs = [], onStart, onBack } = props
  const state = usePracticeFocus(props)
  const showLayout =
    problem !== null &&
    (problem.status === 'active' || problem.status === 'revealed' || problem.status === 'submitted')

  return (
    <div data-testid="practice-focus" className="mx-auto w-full max-w-5xl p-6">
      <PracticeHeader problem={problem} crumbs={crumbs} onExit={state.handleExit} />
      {state.actionError ? (
        <p role="alert" className="mb-2">
          {state.actionError}
        </p>
      ) : undefined}
      {problem === null ? <IdleState busy={busy} onStart={onStart} /> : undefined}
      {problem?.status === 'left' ? (
        <PausedState
          busy={busy}
          draft={problem.draft ?? ''}
          onResume={() => void state.runAction({ action: 'resume' })}
          onBack={onBack}
        />
      ) : undefined}
      {problem?.status === 'skipped' ? <SkippedState busy={busy} onStart={onStart} /> : undefined}
      {showLayout ? (
        <ProblemLayout
          problem={problem}
          busy={busy}
          state={state}
          onStart={onStart}
          onBack={onBack}
          testRuns={props.testRuns}
        />
      ) : undefined}
      <RevealDialog
        open={state.revealOpen}
        onOpenChange={state.setRevealOpen}
        onReveal={() => state.handleRevealStep({ action: 'reveal' })}
        onSolutionSeen={() => state.handleRevealStep({ action: 'solution-seen' })}
      />
    </div>
  )
}

export { PracticeFocus }
export type { PracticeFocusProps, PracticeTestControls }
