import type { PathGraph } from '@moko/agent-contract'
import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { Item, ItemContent, ItemDescription, ItemTitle } from '@moko/ui/components/item'
import { SectionHeader } from '@moko/ui/components/section-header'
import { useState } from 'react'

import type { Project } from '../../lib/chat'
import { useWorkspace } from '../../lib/workspace'
import { GraphRevisionCard } from './graph-revision-card'
import { EndOfPath, MilestoneDetail, statusWords } from './milestone-detail'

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

function SourcesCheck({ project }: { project: Project }) {
  const { checkSources } = useWorkspace()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const check = (): void => {
    setBusy(true)
    setError(undefined)
    checkSources(project.id)
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : String(reason)),
      )
      .finally(() => setBusy(false))
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-meta text-muted-foreground">
      {project.grounding === 'none' ? <span>Not checked against current sources</span> : undefined}
      <Button type="button" variant="ghost" size="xs" disabled={busy} onClick={check}>
        {busy ? 'Checking sources…' : 'Check sources again'}
      </Button>
      {error === undefined ? undefined : (
        <span role="status" className="text-destructive">
          Couldn't check sources: {error}
        </span>
      )}
    </div>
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
      <SourcesCheck project={project} />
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
                  variant={unavailable ? 'muted' : 'outline'}
                  size="xs"
                >
                  <ItemContent>
                    <ItemTitle className="text-ui">{milestone.outcome}</ItemTitle>
                    {milestone.id === graph.suggestedNext ? (
                      <Badge variant="secondary">Suggested next</Badge>
                    ) : undefined}
                    {state && state.status !== 'suggested-next' ? (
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
      <Item variant="outline" size="xs" className="max-w-2xl flex-wrap">
        <ItemContent>
          <ItemTitle className="text-ui">{selected.outcome}</ItemTitle>
          {selectedProgress === undefined ? undefined : (
            <ItemDescription className="text-meta">
              {statusWords(graph, selectedProgress)}
            </ItemDescription>
          )}
        </ItemContent>
        <div className="basis-full">
          <MilestoneDetail
            projectId={project.id}
            graph={graph}
            milestone={selected}
            progress={selectedProgress}
            detailing={project.detailing}
            detailingError={project.detailingError}
          />
        </div>
      </Item>
      {selected.id !== graph.suggestedNext ? (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="self-start"
          onClick={() => setSelectedId(graph.suggestedNext)}
        >
          Back to the suggested next
        </Button>
      ) : undefined}
      {project.progress?.endOfPath === undefined ? undefined : (
        <EndOfPath graph={graph} progress={project.progress} />
      )}
      {proposal !== undefined && 'graph' in proposal ? (
        <GraphRevisionCard projectId={project.id} proposal={proposal} />
      ) : undefined}
    </section>
  )
}
