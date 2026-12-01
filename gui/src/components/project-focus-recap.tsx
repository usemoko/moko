import type {
  FocusActivity,
  FocusNextStep,
  ProjectFocusClaim,
  ProjectFocusRecap as ProjectFocusRecapData,
} from '@moko/agent-contract/focus'
import { Button } from '@moko/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@moko/ui/components/card'
import { useId } from 'react'

import {
  activityKindLabel,
  formatWhen,
  nextStepKindLabel,
  projectRoleLabel,
  projectWorkLabel,
} from './focus-recap-lib'
import { useProjectFocusRecap } from './use-project-focus-recap'

/**
 * Project Focus recap (#93): GET /projects/:projectId/focus; Refresh POSTs
 * /focus/refresh. Claims show work (independent/assisted) and role
 * (progress/groundwork/uncertainty).
 */

interface ProjectFocusRecapProps {
  projectId: string
}

function ActivityBlock({ activity }: { activity: FocusActivity }) {
  return (
    <section aria-label="Activity" className="flex flex-col gap-1">
      <h3 className="text-sm font-medium">{activityKindLabel(activity.kind)}</h3>
      <p className="text-sm text-muted-foreground">{formatWhen(activity.createdAt)}</p>
      <p className="text-sm whitespace-pre-wrap">{activity.text}</p>
    </section>
  )
}

function ClaimsBlock({ claims }: { claims: ProjectFocusClaim[] }) {
  if (claims.length === 0) {
    return false
  }
  return (
    <section aria-label="Claims" className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">Project progress</h3>
      <ul className="flex flex-col gap-2">
        {claims.map((claim) => (
          <li
            key={`${claim.role}:${claim.work}:${claim.text}:${claim.attemptIds.join(',')}`}
            className="text-sm"
          >
            <span className="text-muted-foreground">
              {projectRoleLabel(claim.role)} · {projectWorkLabel(claim.work)}
              {claim.uncertain ? ' · Uncertain' : ''}
            </span>
            <p className="whitespace-pre-wrap">{claim.text}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}

function NextStepBlock({ nextStep }: { nextStep: FocusNextStep }) {
  return (
    <section aria-label="Next step" className="flex flex-col gap-1 rounded-md border p-3">
      <h3 className="text-sm font-medium">Next step · {nextStepKindLabel(nextStep.kind)}</h3>
      <p className="text-sm whitespace-pre-wrap">{nextStep.text}</p>
    </section>
  )
}

function GoalBlock({ goal }: { goal: string }) {
  return (
    <section aria-label="Goal" className="flex flex-col gap-1">
      <h3 className="text-sm font-medium">Current goal</h3>
      <p className="text-sm whitespace-pre-wrap">{goal}</p>
    </section>
  )
}

function FocusBody({
  error,
  recap,
  busy,
}: {
  error: string | undefined
  recap: ProjectFocusRecapData | undefined
  busy: boolean
}) {
  const alert = error ? (
    <p role="alert" className="text-destructive">
      {error}
    </p>
  ) : undefined
  if (recap) {
    return (
      <>
        {alert}
        <GoalBlock goal={recap.goal} />
        <ActivityBlock activity={recap.activity} />
        <ClaimsBlock claims={recap.claims} />
        {recap.nextStep ? <NextStepBlock nextStep={recap.nextStep} /> : undefined}
      </>
    )
  }
  if (alert) {
    return alert
  }
  if (busy) {
    return <p className="text-sm text-muted-foreground">Loading Focus…</p>
  }
  return false
}

function ProjectFocusRecap({ projectId }: ProjectFocusRecapProps) {
  const titleId = useId()
  const { busy, error, visibleRecap, generatedAt, onRefresh } = useProjectFocusRecap(projectId)
  return (
    <Card aria-labelledby={titleId} className="mb-4">
      <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0">
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle>
            <h2 id={titleId}>Focus</h2>
          </CardTitle>
          <CardDescription>
            {typeof generatedAt === 'number' ? (
              <>Project progress · updated {formatWhen(generatedAt)}</>
            ) : (
              <>Project progress under the current goal</>
            )}
          </CardDescription>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void onRefresh()}
        >
          Refresh
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <FocusBody error={error} recap={visibleRecap} busy={busy} />
      </CardContent>
    </Card>
  )
}

export { ProjectFocusRecap }
export type { ProjectFocusRecapProps }
