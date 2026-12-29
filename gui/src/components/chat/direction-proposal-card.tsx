import type { DirectionPlan, GraphPathProposal, Project } from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@moko/ui/components/card'
import { Checkbox } from '@moko/ui/components/checkbox'
import { Label } from '@moko/ui/components/label'
import { SectionHeader } from '@moko/ui/components/section-header'
import { Check, Compass } from 'lucide-react'
import { useState } from 'react'

import { acceptDirection, decideDirectionGoal } from '../../lib/direction'
import { useWorkspace } from '../../lib/workspace'
import { CompactMap } from '../focus/compact-map'
import { CHANGE_LABEL } from '../focus/graph-revision-card'

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason)
}

function GoalSwap({ project, plan }: { project: Project; plan: DirectionPlan }) {
  const { reload } = useWorkspace()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  if (plan.refinedGoal === undefined) return
  const decide = (decision: 'use' | 'keep'): void => {
    setBusy(true)
    setError(undefined)
    decideDirectionGoal(project.id, decision)
      .then(reload)
      .catch((reason: unknown) => setError(messageOf(reason)))
      .finally(() => setBusy(false))
  }
  const used = plan.goalDecision === 'use'
  return (
    <div className="flex flex-col gap-1">
      <SectionHeader as="p" title="Goal" />
      {used ? undefined : (
        <p className="text-meta text-muted-foreground line-through">{project.goal}</p>
      )}
      <p className="text-body">{plan.refinedGoal}</p>
      {plan.goalDecision === undefined ? (
        <div className="flex gap-2 pt-1">
          <Button
            type="button"
            size="xs"
            variant="secondary"
            disabled={busy}
            onClick={() => decide('use')}
          >
            Use this goal
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={busy}
            onClick={() => decide('keep')}
          >
            Keep mine
          </Button>
        </div>
      ) : (
        <p className="flex items-center gap-1 text-meta text-muted-foreground">
          <Check size={12} aria-hidden="true" />
          {used ? 'Goal updated' : 'Kept your goal'}
        </p>
      )}
      {error === undefined ? undefined : (
        <p role="status" className="text-meta text-destructive">
          Couldn't change the goal: {error}
        </p>
      )}
    </div>
  )
}

export function DirectionProposalCard({
  project,
  plan,
  proposal,
  onSuggestChange,
}: {
  project: Project
  plan: DirectionPlan
  proposal: GraphPathProposal
  onSuggestChange?: () => void
}) {
  const { reload } = useWorkspace()
  const [remember, setRemember] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  const toggle = (offer: string, on: boolean): void =>
    setRemember((chosen) => (on ? [...chosen, offer] : chosen.filter((item) => item !== offer)))
  const accept = (): void => {
    setBusy(true)
    setError(undefined)
    acceptDirection(project.id, proposal.id, remember)
      .then(reload)
      .catch((reason: unknown) => setError(messageOf(reason)))
      .finally(() => setBusy(false))
  }

  return (
    <Card size="sm" role="status" aria-label="Suggested direction" className="gap-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-ui">
          <Compass size={14} strokeWidth={1.5} aria-hidden="true" />
          Suggested direction
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-ui text-muted-foreground">{proposal.reason}</p>
        {plan.lessEvidence ? (
          <p className="text-meta text-muted-foreground">
            Drafted before you finished answering, so it rests on less evidence. Treat it as a first
            guess.
          </p>
        ) : undefined}
        <GoalSwap project={project} plan={plan} />
        <div className="flex flex-col gap-2">
          <SectionHeader as="p" title="Milestones" />
          <CompactMap graph={proposal.graph} />
          {proposal.changes.every((change) => change.kind === 'added') ? undefined : (
            <ul
              aria-label="Changed from the last draft"
              className="flex flex-col gap-0.5 text-meta"
            >
              {proposal.changes.map((change) => (
                <li key={`${change.kind}-${change.milestoneId}`}>
                  <span className="text-muted-foreground">{CHANGE_LABEL[change.kind]}:</span>{' '}
                  {change.outcome}
                </li>
              ))}
            </ul>
          )}
          {proposal.grounding === 'none' ? (
            <p className="text-meta text-muted-foreground">Not checked against current sources</p>
          ) : undefined}
        </div>
        {plan.remember.length === 0 ? undefined : (
          <div className="flex flex-col gap-2">
            <SectionHeader as="p" title="Remember about you, in every Project?" />
            {plan.remember.map((offer) => (
              <Label key={offer} className="flex items-center gap-2 text-ui font-normal">
                <Checkbox
                  checked={remember.includes(offer)}
                  disabled={busy}
                  onCheckedChange={(on) => toggle(offer, on === true)}
                />
                {offer}
              </Label>
            ))}
          </div>
        )}
        {error === undefined ? undefined : (
          <p role="status" className="text-meta text-destructive">
            Couldn't use this direction: {error}
          </p>
        )}
      </CardContent>
      <CardFooter className="gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy}
          aria-busy={busy}
          onClick={accept}
        >
          Use this direction
        </Button>
        {onSuggestChange === undefined ? undefined : (
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onSuggestChange}>
            Suggest a change
          </Button>
        )}
      </CardFooter>
    </Card>
  )
}
