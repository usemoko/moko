import type {
  DetailingError,
  Milestone,
  MilestoneProgress,
  MilestoneSource,
  MilestoneWhy,
  PathGraph,
  PathProgress,
  PathStep,
  PickNext,
  StepProgress,
} from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import { Checkbox } from '@moko/ui/components/checkbox'
import { Label } from '@moko/ui/components/label'
import { RadioGroup, RadioGroupItem } from '@moko/ui/components/radio-group'
import { useEffect, useState } from 'react'

import { readMilestoneWhy, retryDetailing } from '../../lib/direction'
import { useWorkspace } from '../../lib/workspace'
import { InlineError } from '../inline-error'
import { LoadingIndicator } from '../loading-indicator'
import { createSource } from '../sources/api'
import { useSetDirection } from './direction-banner'
import { useStepLaunch } from './use-step-launch'

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason)
}

function useSaving() {
  const [error, setError] = useState<string | undefined>(undefined)
  const run = (failure: string, action: () => Promise<unknown>): void => {
    setError(undefined)
    action().catch((reason: unknown) => setError(`${failure}: ${messageOf(reason)}`))
  }
  return { error, run }
}

function joined(names: readonly string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

function outcomes(graph: PathGraph, ids: readonly string[]): string {
  return joined(ids.map((id) => graph.milestones.find((m) => m.id === id)?.outcome ?? id))
}

function statusWords(graph: PathGraph, progress: MilestoneProgress): string {
  switch (progress.status) {
    case 'shown':
      return 'Shown'
    case 'moved-on-not-shown':
      return 'Moved on, not shown yet'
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
  step,
  state,
  busy,
  inRepo,
  onStart,
  onTick,
}: {
  step: PathStep
  state: StepProgress['state'] | undefined
  busy: boolean
  inRepo: boolean
  onStart: () => void
  onTick: (checked: boolean) => void
}) {
  const kind = [STEP_KIND_WORDS[step.kind], step.stage].filter(Boolean).join(' · ')
  const finished = state === 'solved' || state === 'ticked'
  if (step.kind === 'read' || step.kind === 'design') {
    return (
      <li className="flex items-center gap-2">
        <Label className="flex items-center gap-2 text-ui font-normal">
          <Checkbox checked={state === 'ticked'} onCheckedChange={onTick} />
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

function TagLine({
  milestone,
  progress,
}: {
  milestone: Milestone
  progress: MilestoneProgress | undefined
}) {
  const demonstrated = progress?.demonstratedTags ?? []
  const missing = progress?.missingTags ?? milestone.conceptTags
  const text =
    demonstrated.length === 0
      ? `Covers ${joined(milestone.conceptTags)}`
      : missing.length === 0
        ? `Demonstrated: ${joined(demonstrated)}`
        : `Demonstrated: ${joined(demonstrated)}. Not yet: ${joined(missing)}`
  return <p className="text-meta text-muted-foreground">{text}</p>
}

function WhyHere({ projectId, milestoneId }: { projectId: string; milestoneId: string }) {
  const [why, setWhy] = useState<MilestoneWhy | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  useEffect(() => {
    let live = true
    readMilestoneWhy(projectId, milestoneId)
      .then((value) => {
        if (live) setWhy(value)
      })
      .catch((reason: unknown) => {
        if (live) setError(messageOf(reason))
      })
    return () => {
      live = false
    }
  }, [projectId, milestoneId])
  if (error !== undefined) {
    return (
      <p role="alert" className="text-meta text-destructive">
        Couldn't read the brief: {error}
      </p>
    )
  }
  if (why === undefined) {
    return (
      <LoadingIndicator label="Reading the brief…" className="text-meta text-muted-foreground" />
    )
  }
  const summaries = why.concepts.filter((concept) => concept.summary !== undefined)
  if (summaries.length === 0 && why.prerequisites.length === 0) {
    return (
      <p className="text-meta text-muted-foreground">
        No brief was saved with this direction, so there's nothing behind this milestone beyond its
        tags.
      </p>
    )
  }
  return (
    <div aria-label="Why is this here?" className="flex flex-col gap-1 text-meta">
      {summaries.map((concept) => (
        <p key={concept.tag}>
          <span className="text-foreground">{concept.tag}</span>
          <span className="text-muted-foreground">: {concept.summary}</span>
        </p>
      ))}
      {why.prerequisites.map((edge) => (
        <p key={`${edge.concept}>${edge.requires}`} className="text-muted-foreground">
          {edge.concept} builds on {edge.requires}
          {edge.source === undefined ? (
            " (the tutor's own judgment)"
          ) : (
            <>
              {', per '}
              {edge.source.url === undefined ? (
                edge.source.title
              ) : (
                <a
                  className="text-primary underline"
                  href={edge.source.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  {edge.source.title}
                </a>
              )}
            </>
          )}
        </p>
      ))}
      {why.grounding === 'none' ? (
        <p className="text-muted-foreground">Not checked against current sources</p>
      ) : undefined}
    </div>
  )
}

function PickWhatsNext({
  projectId,
  graph,
  pick,
}: {
  projectId: string
  graph: PathGraph
  pick: PickNext
}) {
  const { updateDirection } = useWorkspace()
  const saving = useSaving()
  const [chosen, setChosen] = useState(pick.preselected)
  const options = graph.milestones.filter((item) => pick.milestoneIds.includes(item.id))
  return (
    <div className="flex flex-col gap-2">
      <p className="text-ui">Pick what's next</p>
      <RadioGroup
        aria-label="Pick what's next"
        value={chosen}
        onValueChange={(value) => setChosen(String(value))}
        className="gap-1.5"
      >
        {options.map((option) => (
          <div key={option.id} className="flex flex-col gap-0.5">
            <Label className="flex items-center gap-2 text-ui font-normal">
              <RadioGroupItem value={option.id} />
              {option.outcome}
            </Label>
            {option.id === pick.preselected ? (
              <p className="ps-6 text-meta text-muted-foreground">{pick.reason}</p>
            ) : undefined}
          </div>
        ))}
      </RadioGroup>
      <Button
        type="button"
        variant="secondary"
        size="xs"
        className="self-start"
        onClick={() =>
          saving.run("Couldn't change the Suggested next", () =>
            updateDirection(projectId, { ...graph, suggestedNext: chosen }),
          )
        }
      >
        Make this next
      </Button>
      {saving.error === undefined ? undefined : (
        <p role="alert" className="text-meta text-destructive">
          {saving.error}
        </p>
      )}
    </div>
  )
}

function MilestoneDetail({
  projectId,
  graph,
  milestone,
  progress,
  pickNext,
  detailing,
  detailingError,
}: {
  projectId: string
  graph: PathGraph
  milestone: Milestone
  progress: MilestoneProgress | undefined
  pickNext?: PickNext
  detailing?: string
  detailingError?: DetailingError
}) {
  const { markPath, updateDirection } = useWorkspace()
  const launch = useStepLaunch(projectId)
  const saving = useSaving()
  const [whyOpen, setWhyOpen] = useState(false)
  const isNext = milestone.id === graph.suggestedNext
  const picking = isNext && pickNext !== undefined
  const steps = isNext && !picking ? milestone.steps : undefined
  const drafting = isNext && milestone.steps === undefined && detailing === milestone.id
  useDetailingReload(drafting ? detailing : undefined)
  const showMovedOn = progress !== undefined && !(progress.shown && !progress.movedOn)
  const disagreeTag =
    progress?.status === 'moved-on-not-shown' ? progress.missingTags[0] : undefined
  const mark = (targetKind: 'milestone' | 'step', targetId: string, on: boolean): void =>
    saving.run("Couldn't save that mark", () =>
      markPath(projectId, on ? 'mark' : 'unmark', { targetKind, targetId }),
    )
  return (
    <div className="flex flex-col gap-2">
      <TagLine milestone={milestone} progress={progress} />
      {progress?.lapse === undefined ? undefined : (
        <p className="text-meta text-muted-foreground">{progress.lapse}</p>
      )}
      {disagreeTag === undefined || progress === undefined ? undefined : (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-dashed px-3 py-2">
          <p className="flex-1 text-meta text-muted-foreground">
            You moved on from this. Not yet Demonstrated: {joined(progress.missingTags)}.
          </p>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={launch.busy}
            onClick={() => void launch.tryProblem(milestone, disagreeTag)}
          >
            Try one problem
          </Button>
        </div>
      )}
      {picking ? <PickWhatsNext projectId={projectId} graph={graph} pick={pickNext} /> : undefined}
      {drafting ? (
        <LoadingIndicator label="Drafting steps…" className="text-ui text-muted-foreground" />
      ) : undefined}
      {!drafting &&
      isNext &&
      milestone.steps === undefined &&
      detailingError?.milestoneId === milestone.id ? (
        <DetailingFailed projectId={projectId} error={detailingError} />
      ) : undefined}
      {steps === undefined ? undefined : (
        <ol className="flex flex-col gap-1.5 ps-1 text-ui">
          {steps.map((step) => (
            <StepRow
              key={step.id}
              step={step}
              state={progress?.steps?.find((s) => s.id === step.id)?.state}
              busy={launch.busy}
              inRepo={launch.inRepo}
              onStart={() => void launch.launchStep(milestone.id, step)}
              onTick={(checked) => mark('step', step.id, checked)}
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
      <div className="flex flex-wrap items-center gap-2">
        {showMovedOn && progress !== undefined ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => mark('milestone', milestone.id, !progress.movedOn)}
          >
            {progress.movedOn ? 'Undo moved on' : "I've moved on"}
          </Button>
        ) : undefined}
        {isNext ? undefined : (
          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={() =>
              saving.run("Couldn't change the Suggested next", () =>
                updateDirection(projectId, { ...graph, suggestedNext: milestone.id }),
              )
            }
          >
            Make this next
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-expanded={whyOpen}
          onClick={() => setWhyOpen(!whyOpen)}
        >
          Why is this here?
        </Button>
      </div>
      {whyOpen ? <WhyHere projectId={projectId} milestoneId={milestone.id} /> : undefined}
      {saving.error === undefined ? undefined : (
        <p role="alert" className="text-meta text-destructive">
          {saving.error}
        </p>
      )}
    </div>
  )
}

function EndOfPath({
  projectId,
  graph,
  progress,
}: {
  projectId: string
  graph: PathGraph
  progress: PathProgress
}) {
  const direction = useSetDirection(projectId)
  const notShown = progress.endOfPath?.notShown ?? []
  return (
    <div className="flex flex-col items-start gap-2 text-ui text-muted-foreground">
      <p>Every milestone is Shown or Moved on.</p>
      {notShown.length === 0 ? undefined : <p>Not shown yet: {outcomes(graph, notShown)}.</p>}
      <Button
        type="button"
        variant="secondary"
        size="xs"
        disabled={direction.busy}
        aria-busy={direction.busy}
        onClick={direction.start}
      >
        Set a new direction
      </Button>
      {direction.error === undefined ? undefined : <InlineError message={direction.error} />}
    </div>
  )
}

export { EndOfPath, MilestoneDetail, outcomes, statusWords }
