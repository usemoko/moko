import { NEVER_FINISHES, SNIPPET_TIME_LIMIT_SECONDS } from '@moko/agent-contract/prediction-checks'
import type { PredictionCheck as Check } from '@moko/agent-contract/prediction-checks'
import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { SectionHeader } from '@moko/ui/components/section-header'
import { Spinner } from '@moko/ui/components/spinner'
import { Textarea } from '@moko/ui/components/textarea'
import { useState } from 'react'

import { LANGUAGE_LABELS } from '../../lib/execution-setup'
import { InlineError } from '../inline-error'
import { SetupPrompt } from '../practice/test-results'
import type { PredictionCheckControls } from './use-prediction-check'

const SETUP_COPY = {
  title: 'The snippet could not run',
  description:
    'Your prediction is saved. Finish code execution setup so Moko can run the snippet on your computer, then run it again. You can also answer in chat instead.',
}

function OutputBlock({ label, text }: { label: string; text: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-meta text-muted-foreground">{label}</span>
      <pre className="rounded-md border p-2 font-mono text-meta break-all whitespace-pre-wrap">
        {text.length > 0 ? text : '(no output)'}
      </pre>
    </div>
  )
}

function actualOutput(check: Check): string {
  const output = check.run?.output ?? ''
  if (check.run?.status !== 'timed_out') return output
  const note = `(still running after ${SNIPPET_TIME_LIMIT_SECONDS} seconds, so Moko stopped it)`
  return output.length > 0 ? `${output}${note}` : note
}

function Comparison({ check }: { check: Check }) {
  const matched = check.outcome === 'answered'
  return (
    <div className="flex flex-col gap-2">
      <div>
        <Badge variant={matched ? 'secondary' : 'destructive'}>
          {matched ? 'Matched' : 'Different from your prediction'}
        </Badge>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <OutputBlock label="Your prediction" text={check.prediction ?? ''} />
        <OutputBlock label="Actual output" text={actualOutput(check)} />
      </div>
    </div>
  )
}

function PredictionForm(props: { running: boolean; onPredict: (prediction: string) => void }) {
  const [draft, setDraft] = useState('')
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        props.onPredict(draft)
      }}
    >
      <Textarea
        aria-label="Predicted output"
        className="font-mono"
        placeholder="Type exactly what you expect it to print"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        disabled={props.running}
      />
      <p className="text-meta text-muted-foreground">
        Your prediction is locked in before the code runs.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={props.running} aria-busy={props.running}>
          {props.running ? <Spinner /> : undefined}
          Lock in and run
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={props.running}
          onClick={() => props.onPredict(NEVER_FINISHES)}
        >
          {NEVER_FINISHES}
        </Button>
      </div>
    </form>
  )
}

function Unavailable(props: { controls: PredictionCheckControls; onSetup: () => void }) {
  const { controls } = props
  return (
    <div className="flex flex-col gap-2">
      {controls.setupComplete ? (
        <p className="text-ui">The snippet could not run on this computer.</p>
      ) : (
        <SetupPrompt onSetup={props.onSetup} copy={SETUP_COPY} />
      )}
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={controls.running}
          aria-busy={controls.running}
          onClick={controls.onRerun}
        >
          {controls.running ? <Spinner /> : undefined}
          Run again
        </Button>
      </div>
    </div>
  )
}

function Body(props: { controls: PredictionCheckControls; onSetup: () => void }) {
  const { check } = props.controls
  if (check.prediction === undefined) {
    return <PredictionForm running={props.controls.running} onPredict={props.controls.onPredict} />
  }
  if (check.run !== undefined && check.run.status !== 'unavailable') {
    return <Comparison check={check} />
  }
  return <Unavailable {...props} />
}

export function PredictionCheck(props: { controls: PredictionCheckControls; onSetup: () => void }) {
  const { check, error } = props.controls
  return (
    <section aria-label="Prediction check" className="flex flex-col gap-2 rounded-lg border p-3">
      <SectionHeader as="h3" title={`Predict the output · ${LANGUAGE_LABELS[check.language]}`} />
      <Body {...props} />
      {error === undefined ? undefined : <InlineError message={error} />}
    </section>
  )
}
