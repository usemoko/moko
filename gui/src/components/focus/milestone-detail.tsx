import type {
  DetailingError,
  Milestone,
  MilestoneProgress,
  MilestoneSource,
  PathGraph,
  PathProgress,
  PathStep,
  StepProgress,
} from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import { Checkbox } from '@moko/ui/components/checkbox'
import { Label } from '@moko/ui/components/label'
import { useEffect, useState } from 'react'

import { retryDetailing } from '../../lib/direction'
import { useWorkspace } from '../../lib/workspace'
import { LoadingIndicator } from '../loading-indicator'
import { createSource } from '../sources/api'
import { useStepLaunch } from './use-step-launch'

function outcomes(graph: PathGraph, ids: readonly string[]): string {
  const names = ids.map((id) => graph.milestones.find((m) => m.id === id)?.outcome ?? id)
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

function statusWords(graph: PathGraph, progress: MilestoneProgress): string {
  switch (progress.status) {
    case 'shown':
      return 'Shown'
    case 'moved-on-not-shown':
      return `Moved on, not shown yet: ${progress.missingTags.join(', ')}`
    case 'suggested-next':
      return 'Suggested next'
    case 'available':
      return 'Available'
    case 'after':
      return `After ${outcomes(graph, progress.after)}`
  }
}

const STEP_KIND_WORDS: Record<PathStep['kind'], string> = {
  practice: 'Practice',
  read: 'Read',
  build: 'Build',
  design: 'Design',
}

const STEP_STATE_WORDS: Partial<Record<StepProgress['state'], string>> = {
  attempted: 'Attempted',
  solved: 'Solved',
}

function StartButton({ busy, onStart }: { busy: boolean; onStart: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      className="ms-auto shrink-0"
      disabled={busy}
      onClick={onStart}
    >
      Start
    </Button>
  )
}

function StepRow({
  projectId,
  step,
  state,
  busy,
  inRepo,
  onStart,
}: {
  projectId: string
  step: PathStep
  state: StepProgress['state'] | undefined
  busy: boolean
  inRepo: boolean
  onStart: () => void
}) {
  const { markPath } = useWorkspace()
  const kind = [STEP_KIND_WORDS[step.kind], step.stage].filter(Boolean).join(' · ')
  const finished = state === 'solved' || state === 'ticked'
  if (step.kind === 'read' || step.kind === 'design') {
    return (
      <li className="flex items-center gap-2">
        <Label className="flex items-center gap-2 text-ui font-normal">
          <Checkbox
            checked={state === 'ticked'}
            onCheckedChange={(checked) =>
              void markPath(projectId, checked ? 'mark' : 'unmark', {
                targetKind: 'step',
                targetId: step.id,
              })
            }
          />
          <span>
            {step.text} <span className="text-muted-foreground">({kind})</span>
          </span>
        </Label>
        {finished ? undefined : <StartButton busy={busy} onStart={onStart} />}
      </li>
    )
  }
  const words = state === undefined ? undefined : STEP_STATE_WORDS[state]
  return (
    <li className="flex items-baseline gap-2 ps-6">
      <span>
        {step.text} <span className="text-muted-foreground">({kind})</span>
        {inRepo && step.repo !== undefined ? (
          <span className="block text-meta text-muted-foreground">
            In {step.repo.files.join(', ')}
          </span>
        ) : undefined}
      </span>
      {words === undefined ? undefined : (
        <span className="text-meta text-muted-foreground">{words}</span>
      )}
      {finished ? undefined : <StartButton busy={busy} onStart={onStart} />}
    </li>
  )
}

const DETAILING_POLL_MS = 2000

function useDetailingReload(detailing: string | undefined): void {
  const { reload } = useWorkspace()
  useEffect(() => {
    if (detailing === undefined) return
    const timer = setInterval(() => void reload(), DETAILING_POLL_MS)
    return () => clearInterval(timer)
  }, [detailing, reload])
}

function DetailingFailed({ projectId, error }: { projectId: string; error: DetailingError }) {
  const { reload } = useWorkspace()
  const [busy, setBusy] = useState(false)
  const retry = (): void => {
    setBusy(true)
    retryDetailing(projectId)
      .then(reload)
      .catch(() => reload())
      .finally(() => setBusy(false))
  }
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-ui">
      <span className="text-destructive">Couldn't draft steps: {error.message}</span>
      <Button type="button" variant="ghost" size="xs" disabled={busy} onClick={retry}>
        Try again
      </Button>
    </div>
  )
}

function MilestoneSourceRow({ projectId, source }: { projectId: string; source: MilestoneSource }) {
  const [state, setState] = useState<'idle' | 'adding' | 'added'>('idle')
  const [error, setError] = useState<string | undefined>(undefined)
  const byline = [source.author, source.date].filter((part) => part !== undefined).join(' · ')
  const add = (): void => {
    setState('adding')
    setError(undefined)
    createSource(projectId, { kind: 'url', url: source.url })
      .then(() => setState('added'))
      .catch((reason: unknown) => {
        setState('idle')
        setError(reason instanceof Error ? reason.message : String(reason))
      })
  }
  return (
    <li className="flex flex-col gap-0.5">
      <div className="flex items-baseline gap-2">
        <a
          className="text-ui text-primary underline"
          href={source.url}
          target="_blank"
          rel="noreferrer"
        >
          {source.title}
        </a>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="ms-auto shrink-0"
          disabled={state !== 'idle'}
          onClick={add}
        >
          {state === 'added' ? 'Added' : state === 'adding' ? 'Adding…' : 'Add as Project source'}
        </Button>
      </div>
      {byline === '' ? undefined : <p className="text-meta text-muted-foreground">{byline}</p>}
      {error === undefined ? undefined : (
        <p role="alert" className="text-meta text-destructive">
          {error}
        </p>
      )}
    </li>
  )
}

function MilestoneDetail({
  projectId,
  graph,
  milestone,
  progress,
  detailing,
  detailingError,
}: {
  projectId: string
  graph: PathGraph
  milestone: Milestone
  progress: MilestoneProgress | undefined
  detailing?: string
  detailingError?: DetailingError
}) {
  const { markPath, updateDirection } = useWorkspace()
  const launch = useStepLaunch(projectId)
  const partial =
    progress !== undefined && !progress.shown && progress.demonstratedTags.length > 0
      ? `Demonstrated: ${progress.demonstratedTags.join(', ')}. Not yet: ${progress.missingTags.join(', ')}.`
      : undefined
  const steps = milestone.id === graph.suggestedNext ? milestone.steps : undefined
  const drafting = steps === undefined && detailing === milestone.id
  useDetailingReload(drafting ? detailing : undefined)
  const showMovedOn = progress !== undefined && !(progress.shown && !progress.movedOn)
  return (
    <div className="flex flex-col gap-2">
      {partial === undefined ? undefined : (
        <p className="text-meta text-muted-foreground">{partial}</p>
      )}
      {progress?.lapse === undefined ? undefined : (
        <p className="text-meta text-muted-foreground">{progress.lapse}</p>
      )}
      {drafting ? (
        <LoadingIndicator label="Drafting steps…" className="text-ui text-muted-foreground" />
      ) : undefined}
      {!drafting &&
      milestone.id === graph.suggestedNext &&
      steps === undefined &&
      detailingError?.milestoneId === milestone.id ? (
        <DetailingFailed projectId={projectId} error={detailingError} />
      ) : undefined}
      {steps === undefined ? undefined : (
        <ol className="flex flex-col gap-1.5 ps-1 text-ui">
          {steps.map((step) => (
            <StepRow
              key={step.id}
              projectId={projectId}
              step={step}
              state={progress?.steps?.find((s) => s.id === step.id)?.state}
              busy={launch.busy}
              inRepo={launch.inRepo}
              onStart={() => void launch.launchStep(milestone.id, step)}
            />
          ))}
        </ol>
      )}
      {launch.error === undefined ? undefined : (
        <p role="alert" className="text-meta text-destructive">
          {launch.error}
        </p>
      )}
      {milestone.sources.length === 0 ? undefined : (
        <ul aria-label="Milestone sources" className="flex flex-col gap-2">
          {milestone.sources.map((source) => (
            <MilestoneSourceRow key={source.url} projectId={projectId} source={source} />
          ))}
        </ul>
      )}
      {!showMovedOn && milestone.id === graph.suggestedNext ? undefined : (
        <div className="flex flex-wrap items-center gap-2">
          {showMovedOn && progress !== undefined ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() =>
                void markPath(projectId, progress.movedOn ? 'unmark' : 'mark', {
                  targetKind: 'milestone',
                  targetId: milestone.id,
                })
              }
            >
              {progress.movedOn ? 'Undo moved on' : "I've moved on"}
            </Button>
          ) : undefined}
          {milestone.id !== graph.suggestedNext ? (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={() =>
                void updateDirection(projectId, { ...graph, suggestedNext: milestone.id })
              }
            >
              Make this next
            </Button>
          ) : undefined}
        </div>
      )}
    </div>
  )
}

function EndOfPath({ graph, progress }: { graph: PathGraph; progress: PathProgress }) {
  const notShown = progress.endOfPath?.notShown ?? []
  return (
    <div className="flex flex-col gap-1 text-ui text-muted-foreground">
      <p>Every milestone is Shown or Moved on.</p>
      {notShown.length === 0 ? undefined : <p>Not shown yet: {outcomes(graph, notShown)}.</p>}
    </div>
  )
}

export { EndOfPath, MilestoneDetail, outcomes, statusWords }
