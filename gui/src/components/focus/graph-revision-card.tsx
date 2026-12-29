import type { GraphPathProposal, PathChange, PathDecision } from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import { Compass } from 'lucide-react'
import { useState } from 'react'

import { useWorkspace } from '../../lib/workspace'
import { TeachingCue } from '../chat/teaching-cue'
import { CompactMap } from './compact-map'

export const CHANGE_LABEL: Record<PathChange['kind'], string> = {
  added: 'New',
  dropped: 'Dropped',
  renamed: 'Renamed',
  rewired: 'Prerequisites changed',
  detailed: 'Steps written out',
  moved: 'Moved to another thread',
}

export function GraphRevisionCard({
  projectId,
  proposal,
  onSuggestChange,
}: {
  projectId: string
  proposal: GraphPathProposal
  onSuggestChange?: () => void
}) {
  const { decidePath, projects } = useWorkspace()
  const current = projects.find((project) => project.id === projectId)?.graph
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const first = proposal.changes.every((change) => change.kind === 'added')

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
      label="Direction suggestion"
      icon={<Compass size={14} strokeWidth={1.5} aria-hidden="true" />}
      action={
        <>
          {onSuggestChange === undefined ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={busy}
              onClick={() => decide('dismiss')}
            >
              Dismiss
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={busy}
              onClick={onSuggestChange}
            >
              Suggest a change
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            size="xs"
            disabled={busy}
            aria-busy={busy}
            onClick={() => decide('accept')}
          >
            Use this direction
          </Button>
        </>
      }
      footer={
        <>
          <CompactMap graph={proposal.graph} current={first ? undefined : current} />
          {first ? undefined : (
            <ul className="flex flex-col gap-0.5 text-foreground">
              {proposal.changes.map((change) => (
                <li key={`${change.kind}-${change.milestoneId}`}>
                  <span className="text-muted-foreground">{CHANGE_LABEL[change.kind]}:</span>{' '}
                  {change.outcome}
                </li>
              ))}
            </ul>
          )}
          {proposal.grounding === 'none' ? (
            <p className="text-muted-foreground">Not checked against current sources</p>
          ) : proposal.checked === undefined ? undefined : (
            <p className="text-muted-foreground">
              Checked {proposal.checked.length}{' '}
              {proposal.checked.length === 1 ? 'source' : 'sources'}: {proposal.checked.join(', ')}
            </p>
          )}
          {proposal.searchCost === undefined ? undefined : (
            <p className="text-muted-foreground">
              {proposal.searchCost.searches} web{' '}
              {proposal.searchCost.searches === 1 ? 'search' : 'searches'}, up to $
              {proposal.searchCost.usd.toFixed(2)} on your API bill
            </p>
          )}
          {error === undefined ? undefined : (
            <p role="status" className="text-destructive">
              Couldn't update the direction: {error}
            </p>
          )}
        </>
      }
    >
      <span>
        {first ? 'Suggested direction.' : 'Suggested change to your direction.'} {proposal.reason}
      </span>
    </TeachingCue>
  )
}
