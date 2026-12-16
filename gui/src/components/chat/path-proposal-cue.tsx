import type { PathProposal } from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import { Route } from 'lucide-react'
import { useState } from 'react'

import { useWorkspace } from '../../lib/workspace'
import { GraphRevisionCard } from '../focus/graph-revision-card'
import { TeachingCue } from './teaching-cue'

export function PathProposalCue(props: {
  projectId: string
  proposal: PathProposal
  onSuggestChange: () => void
}) {
  const { proposal } = props
  if ('graph' in proposal) return <GraphRevisionCard {...props} proposal={proposal} />
  return <StepsProposalCue {...props} proposal={proposal} />
}

function StepsProposalCue({
  projectId,
  proposal,
  onSuggestChange,
}: {
  projectId: string
  proposal: Extract<PathProposal, { path: string[] }>
  onSuggestChange: () => void
}) {
  const { decidePath } = useWorkspace()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  const accept = (): void => {
    setBusy(true)
    setError(undefined)
    decidePath(projectId, proposal.id, 'accept')
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : String(reason)),
      )
      .finally(() => setBusy(false))
  }

  return (
    <TeachingCue
      role="status"
      label="Path suggestion"
      icon={<Route size={14} strokeWidth={1.5} aria-hidden="true" />}
      action={
        <>
          <Button type="button" variant="ghost" size="xs" disabled={busy} onClick={onSuggestChange}>
            Suggest a change
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            disabled={busy}
            aria-busy={busy}
            onClick={accept}
          >
            Use this path
          </Button>
        </>
      }
      footer={
        <>
          <ol className="list-decimal ps-5 text-foreground">
            {proposal.path.map((step, index) => (
              <li key={index}>{step}</li>
            ))}
          </ol>
          {proposal.nextStep === null ? undefined : <p>Next: {proposal.nextStep}</p>}
          <p>Read it over. Use it if it fits, or tell the tutor what's missing or should change.</p>
          {error === undefined ? undefined : (
            <p role="status" className="text-destructive">
              Couldn't update the path: {error}
            </p>
          )}
        </>
      }
    >
      <span>Suggested path. {proposal.reason}</span>
    </TeachingCue>
  )
}
