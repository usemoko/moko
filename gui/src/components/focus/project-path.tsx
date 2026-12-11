import { Button } from '@moko/ui/components/button'
import { SectionHeader } from '@moko/ui/components/section-header'

import type { Project } from '../../lib/chat'
import { PathProposalCue } from '../chat/path-proposal-cue'

export function ProjectPath({ project, onEdit }: { project: Project; onEdit: () => void }) {
  const { path, nextStep, pathProposal } = project
  if (path.length === 0 && nextStep === null && pathProposal === undefined) return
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
      {pathProposal === undefined ? undefined : (
        <PathProposalCue projectId={project.id} proposal={pathProposal} />
      )}
    </section>
  )
}
