import type { PathDecision, PathProposal } from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import { Route } from 'lucide-react'
import { useState } from 'react'

import { useWorkspace } from '../../lib/workspace'
import { TeachingCue } from './teaching-cue'

export function PathProposalCue({
  projectId,
  proposal,
}: {
  projectId: string
  proposal: PathProposal
}) {
  const { decidePath } = useWorkspace()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  const decide = (decision: PathDecision): void => {
    setBusy(true)
    setError(undefined)
    decidePath(projectId, proposal.id, decision)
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
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={busy}
            aria-busy={busy}
            onClick={() => decide('dismiss')}
          >
            Dismiss
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            disabled={busy}
            aria-busy={busy}
            onClick={() => decide('accept')}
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
          {error === undefined ? undefined : (
            <p role="status" className="text-destructive">
              Couldn't update the path: {error}
            </p>
          )}
        </>
      }
    >
      <span>New path suggested. {proposal.reason}</span>
    </TeachingCue>
  )
}
