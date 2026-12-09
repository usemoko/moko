import type { PracticeTestRun, PracticeTests } from '@moko/agent-contract/practice-tests'
import { Alert, AlertDescription, AlertTitle } from '@moko/ui/components/alert'
import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { SectionHeader } from '@moko/ui/components/section-header'
import { Spinner } from '@moko/ui/components/spinner'

import { LANGUAGE_LABELS } from '../../lib/execution-setup'

type VisibleTest = PracticeTests['visible'][number]

function testLabel(test: VisibleTest, index: number): string {
  return test.kind === 'performance' ? `Performance test ${index + 1}` : `Example ${index + 1}`
}

function TestIo({ test }: { test: VisibleTest }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-meta">
      <dt className="text-muted-foreground">Input</dt>
      <dd className="font-mono break-all whitespace-pre-wrap">{test.stdin || '(empty)'}</dd>
      <dt className="text-muted-foreground">Expected</dt>
      <dd className="font-mono break-all whitespace-pre-wrap">{test.expectedStdout}</dd>
    </dl>
  )
}

export function VisibleTests({ tests }: { tests: PracticeTests }) {
  return (
    <section aria-label="Tests" className="mt-4 flex flex-col gap-2">
      <SectionHeader as="h3" title={`Tests · ${LANGUAGE_LABELS[tests.language]}`} />
      <p className="text-meta text-muted-foreground">
        Your program reads stdin and prints the answer.
        {tests.hiddenCount > 0 ? ` ${tests.hiddenCount} hidden tests also run on submit.` : ''}
      </p>
      <ul className="flex flex-col gap-2">
        {tests.visible.map((test, index) => (
          <li key={test.id} className="rounded-md border p-2">
            <p className="text-ui">{testLabel(test, index)}</p>
            <TestIo test={test} />
          </li>
        ))}
      </ul>
    </section>
  )
}

const TEST_SETUP_COPY = {
  title: 'Tests could not run',
  description:
    'Finish code execution setup so Moko can run your code locally. This does not count against your attempt; re-run once setup is done.',
}

export function SetupPrompt({
  onSetup,
  copy = TEST_SETUP_COPY,
}: {
  onSetup: () => void
  copy?: { title: string; description: string }
}) {
  return (
    <Alert variant="warning">
      <AlertTitle>{copy.title}</AlertTitle>
      <AlertDescription>{copy.description}</AlertDescription>
      <div className="mt-2">
        <Button type="button" variant="outline" size="sm" onClick={onSetup}>
          Open code execution setup
        </Button>
      </div>
    </Alert>
  )
}

function RunSummary({ run, tests }: { run: PracticeTestRun; tests: PracticeTests }) {
  const passed = new Map(run.results.map((result) => [result.id, result.passed]))
  const hidden = run.results.filter((result) => result.hidden)
  return (
    <div className="flex flex-col gap-2">
      {run.status === 'timed_out' ? (
        <p className="text-ui">Your program ran out of time on at least one test.</p>
      ) : undefined}
      <ul className="flex flex-col gap-2">
        {tests.visible.map((test, index) => (
          <li key={test.id} className="flex flex-col gap-1 rounded-md border p-2">
            <div className="flex items-center gap-2">
              <span className="text-ui">{testLabel(test, index)}</span>
              <Badge variant={passed.get(test.id) === true ? 'secondary' : 'destructive'}>
                {passed.get(test.id) === true ? 'Passed' : 'Failed'}
              </Badge>
            </div>
            {passed.get(test.id) === true ? undefined : <TestIo test={test} />}
          </li>
        ))}
      </ul>
      {hidden.length > 0 ? (
        <p className="text-ui">
          Hidden tests: {hidden.filter((result) => result.passed).length} of {hidden.length} passed
        </p>
      ) : undefined}
    </div>
  )
}

export function TestResultsPanel(props: {
  tests: PracticeTests
  running: boolean
  setupComplete: boolean
  canRequestFeedback: boolean
  onRun: () => void
  onSetup: () => void
  onFeedback: () => void
}) {
  const { tests, running } = props
  const run = tests.latestRun
  return (
    <section aria-label="Test results" className="flex flex-col gap-3">
      <SectionHeader
        as="h3"
        title="Test results"
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={running}
            aria-busy={running}
            onClick={props.onRun}
          >
            {running ? <Spinner /> : undefined}
            {run === undefined ? 'Run tests' : 'Re-run tests'}
          </Button>
        }
      />
      {running ? <p className="text-ui text-muted-foreground">Running tests…</p> : undefined}
      {!running && run === undefined ? (
        <p className="text-ui text-muted-foreground">Tests have not run yet.</p>
      ) : undefined}
      {!running && run?.status === 'unavailable' ? (
        props.setupComplete ? (
          <p className="text-ui">The tests could not run on this computer. Try re-running.</p>
        ) : (
          <SetupPrompt onSetup={props.onSetup} />
        )
      ) : undefined}
      {!running && run !== undefined && run.status !== 'unavailable' ? (
        <RunSummary run={run} tests={tests} />
      ) : undefined}
      {props.canRequestFeedback ? (
        <div>
          <Button type="button" disabled={running} onClick={props.onFeedback}>
            Get feedback
          </Button>
        </div>
      ) : undefined}
    </section>
  )
}
