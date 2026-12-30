import type { MilestoneProgress, PathGraph } from '@moko/agent-contract'
import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { Item, ItemContent, ItemDescription, ItemTitle } from '@moko/ui/components/item'
import { SectionHeader } from '@moko/ui/components/section-header'
import { useState } from 'react'

import type { Project } from '../../lib/chat'
import { graphThreads, threadNexts } from '../../lib/threads'
import { GraphRevisionCard } from './graph-revision-card'
import { EndOfPath, MilestoneDetail, statusWords } from './milestone-detail'
import { depthColumns, EdgeLayer, linksOf, useEdgePaths } from './milestone-map'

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

function MilestoneNode({
  graph,
  milestone,
  state,
  selected,
  threadNext,
  onSelect,
}: {
  graph: PathGraph
  milestone: PathGraph['milestones'][number]
  state: MilestoneProgress | undefined
  selected: boolean
  threadNext: boolean
  onSelect: (id: string) => void
}) {
  const unavailable = state?.available === false && !state.shown && !state.movedOn
  return (
    <Item
      data-node={milestone.id}
      render={
        <button type="button" aria-pressed={selected} onClick={() => onSelect(milestone.id)} />
      }
      variant={unavailable ? 'muted' : 'outline'}
      size="xs"
    >
      <ItemContent>
        <ItemTitle className="text-ui font-normal">{milestone.outcome}</ItemTitle>
        {milestone.id === graph.suggestedNext || threadNext ? (
          <Badge variant="secondary">Suggested next</Badge>
        ) : undefined}
        {state === undefined || state.status === 'suggested-next' ? undefined : (
          <ItemDescription className="text-meta">{statusWords(graph, state)}</ItemDescription>
        )}
      </ItemContent>
    </Item>
  )
}

function MilestoneMap({
  graph,
  progressFor,
  selectedId,
  onSelect,
}: {
  graph: PathGraph
  progressFor: (id: string) => MilestoneProgress | undefined
  selectedId: string
  onSelect: (id: string) => void
}) {
  const { box, edges } = useEdgePaths(linksOf(graph.milestones))
  const tone = ({ from, to }: { from: string; to: string }) => {
    const prerequisite = progressFor(from)
    return {
      dashed: !(prerequisite?.shown === true || prerequisite?.movedOn === true),
      tinted: from === selectedId || to === selectedId,
    }
  }
  const columns = depthColumns(graph.milestones)
  const threads = graphThreads(graph)
  const nexts = new Set(threadNexts(graph, progressFor).values())
  const node = (milestone: PathGraph['milestones'][number]) => (
    <MilestoneNode
      key={milestone.id}
      graph={graph}
      milestone={milestone}
      state={progressFor(milestone.id)}
      selected={selectedId === milestone.id}
      threadNext={threads.length > 1 && nexts.has(milestone.id)}
      onSelect={onSelect}
    />
  )
  if (threads.length < 2) {
    return (
      <div aria-label="Milestone map" className="overflow-x-auto rounded-lg border p-4">
        <div ref={box} className="relative flex w-max min-w-full gap-10">
          <EdgeLayer edges={edges} tone={tone} />
          {columns.map((column, index) => (
            <div key={index} className="relative flex w-52 shrink-0 flex-col justify-center gap-3">
              {column.map(node)}
            </div>
          ))}
        </div>
      </div>
    )
  }
  return (
    <div aria-label="Milestone map" className="overflow-x-auto rounded-lg border p-4">
      <div ref={box} className="relative flex w-max min-w-full flex-col gap-6">
        <EdgeLayer edges={edges} tone={tone} />
        {threads.map((thread) => (
          <div
            key={thread}
            role="group"
            aria-label={thread}
            className="relative flex flex-col gap-2"
          >
            <p className="text-meta text-muted-foreground">{thread}</p>
            <div className="flex gap-10">
              {columns.map((column, index) => (
                <div
                  key={index}
                  className="relative flex w-52 shrink-0 flex-col justify-center gap-3"
                >
                  {column.filter((milestone) => milestone.thread === thread).map(node)}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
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
  const progressFor = (id: string) => project.progress?.milestones.find((item) => item.id === id)
  const selectedProgress = progressFor(selected.id)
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
      <MilestoneMap
        graph={graph}
        progressFor={progressFor}
        selectedId={selected.id}
        onSelect={setSelectedId}
      />
      <Item variant="outline" size="xs" className="max-w-2xl flex-wrap">
        <ItemContent>
          <div className="flex flex-wrap items-center gap-2">
            <ItemTitle className="text-ui">{selected.outcome}</ItemTitle>
            {selectedProgress === undefined ? undefined : (
              <Badge
                variant={selectedProgress.status === 'suggested-next' ? 'secondary' : 'outline'}
              >
                {statusWords(graph, selectedProgress)}
              </Badge>
            )}
          </div>
        </ItemContent>
        <div className="basis-full">
          <MilestoneDetail
            projectId={project.id}
            graph={graph}
            milestone={selected}
            progress={selectedProgress}
            pickNext={project.progress?.pickNext}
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
        <EndOfPath projectId={project.id} graph={graph} progress={project.progress} />
      )}
      {proposal !== undefined && 'graph' in proposal ? (
        <GraphRevisionCard projectId={project.id} proposal={proposal} />
      ) : undefined}
    </section>
  )
}
