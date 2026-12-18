import type {
  Milestone,
  MilestoneProgress,
  PathGraph,
  PathProgress,
  PathStep,
  StepProgress,
} from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import { Checkbox } from '@moko/ui/components/checkbox'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@moko/ui/components/item'
import { Label } from '@moko/ui/components/label'
import { SectionHeader } from '@moko/ui/components/section-header'
import { useEffect, useState } from 'react'

import type { Project } from '../../lib/chat'
import { useWorkspace } from '../../lib/workspace'
import { LoadingIndicator } from '../loading-indicator'
import { GraphRevisionCard } from './graph-revision-card'

const DETAILING_POLL_MS = 2000

export function ProjectPath({ project, onEdit }: { project: Project; onEdit: () => void }) {
  if (project.graph !== undefined) {
    return <ProjectDirection project={project} graph={project.graph} onEdit={onEdit} />
  }
  const { path, nextStep } = project
  const proposal = project.pathProposal
  if (path.length === 0 && nextStep === null && (proposal === undefined || !('graph' in proposal)))
    return
  return (
    <section aria-label="Suggested path" className="flex flex-col gap-3">
      <SectionHeader
        as="p"
        title="Suggested path"
        action={
          <Button type="button" variant="ghost" size="xs" onClick={onEdit}>
            Edit
          </Button>
        }
      />
      {path.length > 0 ? (
        <ol className="flex max-w-2xl list-decimal flex-col gap-1 ps-5 text-ui">
          {path.map((step, index) => (
            <li key={index}>{step}</li>
          ))}
        </ol>
      ) : undefined}
      {nextStep === null ? undefined : (
        <p className="text-ui text-muted-foreground">Next: {nextStep}</p>
      )}
      {proposal !== undefined && 'graph' in proposal ? (
        <GraphRevisionCard projectId={project.id} proposal={proposal} />
      ) : undefined}
    </section>
  )
}

function ProjectDirection({
  project,
  graph,
  onEdit,
}: {
  project: Project
  graph: PathGraph
  onEdit: () => void
}) {
  const proposal = project.pathProposal
  const [selectedId, setSelectedId] = useState(graph.suggestedNext)
  const selected =
    graph.milestones.find((milestone) => milestone.id === selectedId) ?? graph.milestones[0]
  const selectedProgress = project.progress?.milestones.find((item) => item.id === selected.id)
  const depth = new Map<string, number>()
  const byId = new Map(graph.milestones.map((item) => [item.id, item]))
  const getDepth = (id: string): number => {
    const cached = depth.get(id)
    if (cached !== undefined) return cached
    const value =
      Math.max(-1, ...(byId.get(id)?.requires ?? []).map((required) => getDepth(required))) + 1
    depth.set(id, value)
    return value
  }
  const columns = Array.from(
    { length: Math.max(...graph.milestones.map((item) => getDepth(item.id))) + 1 },
    (_, index) => graph.milestones.filter((item) => getDepth(item.id) === index),
  )
  const progressFor = (id: string) => project.progress?.milestones.find((item) => item.id === id)
  const { markPath, updateDirection, reload } = useWorkspace()
  const detailing = project.detailing
  useEffect(() => {
    if (detailing === undefined) return
    const timer = setInterval(() => void reload(), DETAILING_POLL_MS)
    return () => clearInterval(timer)
  }, [detailing, reload])
  return (
    <section aria-label="Direction" className="flex flex-col gap-3">
      <SectionHeader
        as="p"
        title="Direction"
        action={
          <Button type="button" variant="ghost" size="xs" onClick={onEdit}>
            Edit
          </Button>
        }
      />
      <p className="text-ui text-muted-foreground">Toward: {project.goal}</p>
      {project.grounding === 'none' ? (
        <p className="text-meta text-muted-foreground">Not checked against current sources</p>
      ) : undefined}
      <div aria-label="Milestone map" className="flex gap-3 overflow-x-auto rounded-lg border p-3">
        {columns.map((column, index) => (
          <div key={index} className="flex min-w-48 flex-col gap-2">
            {column.map((milestone) => {
              const state = progressFor(milestone.id)
              const unavailable = state?.available === false && !state.shown && !state.movedOn
              return (
                <Item
                  key={milestone.id}
                  render={
                    <button
                      type="button"
                      aria-pressed={selected.id === milestone.id}
                      onClick={() => setSelectedId(milestone.id)}
                    />
                  }
                  variant="outline"
                  size="xs"
                  className={`cursor-pointer ${unavailable ? 'border-dashed' : ''} ${milestone.id === graph.suggestedNext ? 'ring-2 ring-primary/30' : ''}`}
                >
                  <ItemContent>
                    <ItemTitle className="text-ui">{milestone.outcome}</ItemTitle>
                    {state ? (
                      <ItemDescription className="text-meta">
                        {statusWords(graph, state)}
                      </ItemDescription>
                    ) : undefined}
                  </ItemContent>
                </Item>
              )
            })}
          </div>
        ))}
      </div>
      <ItemGroup className="max-w-2xl gap-1.5">
        <MilestoneRow
          projectId={project.id}
          graph={graph}
          milestone={selected}
          progress={selectedProgress}
        />
        {detailing !== undefined && detailing === selected.id ? (
          <LoadingIndicator label="Drafting steps…" className="text-ui text-muted-foreground" />
        ) : undefined}
        {selected.id !== graph.suggestedNext ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setSelectedId(graph.suggestedNext)}
          >
            Back to the suggested next
          </Button>
        ) : undefined}
        <div className="flex flex-wrap gap-2">
          {selectedProgress?.shown ? undefined : (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() =>
                void markPath(project.id, selectedProgress?.movedOn ? 'unmark' : 'mark', {
                  targetKind: 'milestone',
                  targetId: selected.id,
                })
              }
            >
              {selectedProgress?.movedOn ? 'Undo moved on' : "I've moved on"}
            </Button>
          )}
          {selected.id !== graph.suggestedNext ? (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={() =>
                void updateDirection(project.id, { ...graph, suggestedNext: selected.id })
              }
            >
              Make this next
            </Button>
          ) : undefined}
        </div>
        {selected.sources.map((source) => (
          <a
            key={source.url}
            className="text-ui text-primary underline"
            href={source.url}
            target="_blank"
            rel="noreferrer"
          >
            {source.title}
          </a>
        ))}
      </ItemGroup>
      {project.progress?.endOfPath === undefined ? undefined : (
        <EndOfPath graph={graph} progress={project.progress} />
      )}
      {proposal !== undefined && 'graph' in proposal ? (
        <GraphRevisionCard projectId={project.id} proposal={proposal} />
      ) : undefined}
    </section>
  )
}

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

function MilestoneRow({
  projectId,
  graph,
  milestone,
  progress,
}: {
  projectId: string
  graph: PathGraph
  milestone: Milestone
  progress: MilestoneProgress | undefined
}) {
  const { markPath } = useWorkspace()
  const partial =
    progress !== undefined && !progress.shown && progress.demonstratedTags.length > 0
      ? `Demonstrated: ${progress.demonstratedTags.join(', ')}. Not yet: ${progress.missingTags.join(', ')}.`
      : undefined
  const steps = milestone.id === graph.suggestedNext ? milestone.steps : undefined
  return (
    <Item variant="outline" size="xs" className="flex-wrap">
      <ItemContent>
        <ItemTitle className="text-ui">{milestone.outcome}</ItemTitle>
        {progress === undefined ? undefined : (
          <ItemDescription className="text-meta">{statusWords(graph, progress)}</ItemDescription>
        )}
        {partial === undefined ? undefined : (
          <ItemDescription className="text-meta">{partial}</ItemDescription>
        )}
        {progress?.lapse === undefined ? undefined : (
          <ItemDescription className="text-meta">{progress.lapse}</ItemDescription>
        )}
      </ItemContent>
      {progress === undefined || (progress.shown && !progress.movedOn) ? undefined : (
        <ItemActions>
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
        </ItemActions>
      )}
      {steps === undefined ? undefined : (
        <ol className="flex basis-full flex-col gap-1.5 ps-1 text-ui">
          {steps.map((step) => (
            <StepRow
              key={step.id}
              projectId={projectId}
              step={step}
              state={progress?.steps?.find((s) => s.id === step.id)?.state}
            />
          ))}
        </ol>
      )}
    </Item>
  )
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

function StepRow({
  projectId,
  step,
  state,
}: {
  projectId: string
  step: PathStep
  state: StepProgress['state'] | undefined
}) {
  const { markPath } = useWorkspace()
  const kind = [STEP_KIND_WORDS[step.kind], step.stage].filter(Boolean).join(' · ')
  if (step.kind === 'read' || step.kind === 'design') {
    return (
      <li>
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
      </li>
    )
  }
  const words = state === undefined ? undefined : STEP_STATE_WORDS[state]
  return (
    <li className="flex items-baseline gap-2 ps-6">
      <span>
        {step.text} <span className="text-muted-foreground">({kind})</span>
      </span>
      {words === undefined ? undefined : (
        <span className="text-meta text-muted-foreground">{words}</span>
      )}
    </li>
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
