import { Button } from '@moko/ui/components/button'

import { PracticeEditor } from './practice-editor'
import { FEEDBACK, HINT, INITIAL_DRAFT, PROBLEM } from './prototype-model'
import type { LearningVariantProps, ScenarioKey } from './prototype-model'
import { Recap } from './recap'
import { ModelContinuityNotice, WorkspaceHeader } from './workspace-chrome'

function ReviewContent({ scenario }: { scenario: ScenarioKey }) {
  if (scenario === 'assisted') {
    return (
      <>
        <h2>Your submitted response</h2>
        <p>{INITIAL_DRAFT}</p>
        <h2>Feedback from Claude Sonnet 4.5</h2>
        <p>{FEEDBACK} This was an assisted attempt because you used the replica-lag hint.</p>
      </>
    )
  }
  if (scenario === 'unfinished') {
    return (
      <>
        <h2>The unfinished problem</h2>
        <p>{PROBLEM}</p>
        <h2>Your saved draft</h2>
        <p>{INITIAL_DRAFT}</p>
        <h2>Hint already shown</h2>
        <p>{HINT}</p>
      </>
    )
  }
  return (
    <>
      <h2>Earlier explanation</h2>
      <p>
        A leader can acknowledge a write before every replica applies it. If two reads go to
        different replicas, each response reflects that replica&apos;s current version.
      </p>
    </>
  )
}

function LearningRecordReview({ scenario }: { scenario: ScenarioKey }) {
  return (
    <details className="focus-review">
      <summary>Read the earlier learning record</summary>
      <div>
        <ReviewContent scenario={scenario} />
      </div>
    </details>
  )
}

function FocusPractice({ session }: { session: LearningVariantProps }) {
  const handleLeave = session.onLeave
  return (
    <main className="focus-practice">
      <Button className="focus-back" variant="ghost" onClick={handleLeave}>
        ← Back to recap
      </Button>
      <PracticeEditor session={session} focused />
    </main>
  )
}

function FocusReturn({ session }: { session: LearningVariantProps }) {
  const handleStartFresh = session.onStartFresh
  const handleResume = session.onResume
  const handleContinue = session.onContinue
  return (
    <main className="focus-layout">
      <section className="focus-recap" aria-label="Welcome back">
        <Recap
          scenario={session.scenario}
          practice={session.practice}
          onStartFresh={handleStartFresh}
          onResume={handleResume}
          layout="focus"
        />
        <Button variant="ghost" onClick={handleContinue}>
          Continue with an explanation
        </Button>
        {session.continued ? (
          <p className="focus-continuation">
            Next, compare two replicas: one has applied v2 and one still holds v1. The client can
            observe both versions if its reads move between them.
          </p>
        ) : undefined}
        <LearningRecordReview scenario={session.scenario} />
      </section>
      {session.modelSwitched ? <ModelContinuityNotice /> : undefined}
    </main>
  )
}

function FocusVariant({ session }: { session: LearningVariantProps }) {
  const handleModelChange = session.onModelChange
  return (
    <div className="prototype-shell">
      <WorkspaceHeader model={session.model} onModelChange={handleModelChange} />
      {session.practice.active ? (
        <FocusPractice session={session} />
      ) : (
        <FocusReturn session={session} />
      )}
    </div>
  )
}

export { FocusVariant }
