import type { PathGraph } from '@moko/agent-contract'
import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { Item, ItemContent, ItemGroup, ItemTitle } from '@moko/ui/components/item'
import { SectionHeader } from '@moko/ui/components/section-header'

import type { Project } from '../../lib/chat'
import { GraphRevisionCard } from './graph-revision-card'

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
      <ItemGroup className="max-w-2xl gap-1.5">
        {graph.milestones.map((milestone) => (
          <Item key={milestone.id} variant="outline" size="xs">
            <ItemContent>
              <ItemTitle className="text-ui">{milestone.outcome}</ItemTitle>
            </ItemContent>
            {milestone.id === graph.suggestedNext ? (
              <Badge variant="outline">Suggested next</Badge>
            ) : undefined}
          </Item>
        ))}
      </ItemGroup>
      {proposal !== undefined && 'graph' in proposal ? (
        <GraphRevisionCard projectId={project.id} proposal={proposal} />
      ) : undefined}
    </section>
  )
}
