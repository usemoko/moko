import type { Milestone } from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@moko/ui/components/card'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from '@moko/ui/components/item'
import { SectionHeader } from '@moko/ui/components/section-header'
import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import type { ReactNode } from 'react'

import type { Project } from '../../lib/chat'
import { GraphRevisionCard } from './graph-revision-card'
import { EndOfPath, MilestoneDetail, statusWords } from './milestone-detail'

function FoldRow({
  project,
  graph,
  milestone,
  dense,
}: {
  project: Project
  graph: NonNullable<Project['graph']>
  milestone: Milestone
  dense: boolean
}) {
  const [open, setOpen] = useState(false)
  const progress = project.progress?.milestones.find((item) => item.id === milestone.id)
  const showStatus = progress?.status === 'after' || progress?.status === 'moved-on-not-shown'
  return (
    <div className="flex flex-col gap-2">
      <Item
        size="xs"
        variant={open ? 'muted' : 'outline'}
        render={<button type="button" aria-expanded={open} onClick={() => setOpen(!open)} />}
      >
        <ItemContent>
          <ItemTitle className={`${dense ? 'text-ui' : 'text-body'} font-normal`}>
            {milestone.outcome}
          </ItemTitle>
          {showStatus && progress !== undefined ? (
            <ItemDescription className="text-meta">{statusWords(graph, progress)}</ItemDescription>
          ) : undefined}
        </ItemContent>
        <ItemActions>
          <ChevronRight
            size={14}
            aria-hidden="true"
            className={`text-muted-foreground transition-transform ${open ? 'rotate-90' : ''}`}
          />
        </ItemActions>
      </Item>
      {open ? (
        <div className="ps-3">
          <MilestoneDetail
            projectId={project.id}
            graph={graph}
            milestone={milestone}
            progress={progress}
          />
        </div>
      ) : undefined}
    </div>
  )
}

function Band({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <SectionHeader as="p" title={title} />
      {children}
    </div>
  )
}

function Frontier({
  project,
  onEdit,
  dense = true,
}: {
  project: Project
  onEdit: () => void
  dense?: boolean
}) {
  const graph = project.graph
  if (graph === undefined) return undefined
  const progressFor = (id: string) => project.progress?.milestones.find((item) => item.id === id)
  const suggestedNext = graph.milestones.find((item) => item.id === graph.suggestedNext)
  const suggestedNextProgress =
    suggestedNext === undefined ? undefined : progressFor(suggestedNext.id)
  const available = graph.milestones.filter((item) => progressFor(item.id)?.status === 'available')
  const later = graph.milestones.filter((item) => progressFor(item.id)?.status === 'after')
  const behind = graph.milestones
    .filter((item) => {
      const status = progressFor(item.id)?.status
      return status === 'shown' || status === 'moved-on-not-shown'
    })
    .sort(
      (a, b) =>
        Number(progressFor(b.id)?.status === 'moved-on-not-shown') -
        Number(progressFor(a.id)?.status === 'moved-on-not-shown'),
    )
  const proposal = project.pathProposal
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
      {project.goal.trim() ? (
        <p className="text-ui text-muted-foreground">Toward: {project.goal}</p>
      ) : undefined}
      {suggestedNext === undefined ? undefined : (
        <Band title="Suggested next">
          <Card size="sm" className="gap-3">
            <CardHeader>
              <CardTitle className={dense ? 'text-ui' : 'text-heading'}>
                {suggestedNext.outcome}
              </CardTitle>
              {suggestedNextProgress === undefined ||
              suggestedNextProgress.status === 'suggested-next' ? undefined : (
                <CardDescription className="text-meta">
                  {statusWords(graph, suggestedNextProgress)}
                </CardDescription>
              )}
            </CardHeader>
            <CardContent>
              <MilestoneDetail
                projectId={project.id}
                graph={graph}
                milestone={suggestedNext}
                progress={suggestedNextProgress}
                pickNext={project.progress?.pickNext}
                detailing={project.detailing}
                detailingError={project.detailingError}
              />
            </CardContent>
          </Card>
        </Band>
      )}
      {available.length === 0 ? undefined : (
        <Band title="Available">
          {available.map((milestone) => (
            <FoldRow
              key={milestone.id}
              project={project}
              graph={graph}
              milestone={milestone}
              dense={dense}
            />
          ))}
        </Band>
      )}
      {later.length === 0 ? undefined : (
        <Band title="Further on">
          {later.map((milestone) => (
            <FoldRow
              key={milestone.id}
              project={project}
              graph={graph}
              milestone={milestone}
              dense={dense}
            />
          ))}
        </Band>
      )}
      {behind.length === 0 ? undefined : (
        <Band title="Behind you">
          {behind.map((milestone) => (
            <FoldRow
              key={milestone.id}
              project={project}
              graph={graph}
              milestone={milestone}
              dense={dense}
            />
          ))}
        </Band>
      )}
      {project.progress?.endOfPath === undefined ? undefined : (
        <EndOfPath projectId={project.id} graph={graph} progress={project.progress} />
      )}
      {proposal !== undefined && 'graph' in proposal ? (
        <GraphRevisionCard projectId={project.id} proposal={proposal} />
      ) : undefined}
    </section>
  )
}

export { Frontier }
