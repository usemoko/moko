import { FocusAttemptInspectResponse } from '@moko/agent-contract/focus'
import type {
  FocusActivity,
  FocusAttemptInspect,
  ProjectFocusClaim,
  ProjectFocusRecap as ProjectFocusRecapData,
} from '@moko/agent-contract/focus'
import { Button } from '@moko/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@moko/ui/components/card'
import { useId, useState } from 'react'

import { agentClient, sidecarError } from '../lib/agent-client'
import { FocusAttemptInspectView } from './focus-attempt-inspect-view'
import {
  activityKindLabel,
  formatWhen,
  nextStepKindLabel,
  projectRoleLabel,
  projectWorkLabel,
} from './focus-recap-lib'
import { useProjectFocusRecap } from './use-project-focus-recap'
import type { ProjectFocusReuseConfirmation } from './use-project-focus-recap'

/**
 * Project Focus recap (#93, #99): GET /projects/:projectId/focus; Refresh
 * POSTs /focus/refresh (SSE may emit confirmation-required for reused-attempts).
 * Claims show work/role; reuseOrigins label original Projects and link inspect.
 * Discuss/practice/resume are opt-in; Discuss never sends.
 */

/** Discuss-in-chat payload: attaches context only; must not send a turn. */
interface ProjectFocusDiscussPayload {
  scope: 'project-focus'
  claimText: string
  attemptIds: string[]
}

interface ProjectFocusRecapProps {
  projectId: string
  /** Attach claim + attempts to the project chat composer; must not send. */
  onDiscussClaim?: (payload: ProjectFocusDiscussPayload) => void
  /** Next-step fresh-problem action (parent starts practice). */
  onPractice?: () => void
  /** Next-step resume action (parent resumes unfinished practice). */
  onResume?: (chatId: string) => void
  /** Show confirmation in chat; refreshing alone does not give consent. */
  onReuseConfirmation?: (payload: ProjectFocusReuseConfirmation) => void
  blockedByPractice?: boolean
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

type Inspection =
  | { kind: 'loading' }
  | { kind: 'ready'; attempt: FocusAttemptInspect }
  | { kind: 'error'; message: string }

function AttemptCitation({
  projectId,
  attemptId,
  ordinal,
  origin,
}: {
  projectId: string
  attemptId: string
  ordinal: number
  origin: string | undefined
}) {
  const detailsId = useId()
  const [inspection, setInspection] = useState<Inspection | undefined>(undefined)
  const citation = origin ? `attempt ${ordinal} from ${origin}` : `attempt ${ordinal}`

  async function toggleInspect(): Promise<void> {
    if (inspection) {
      setInspection(undefined)
      return
    }
    setInspection({ kind: 'loading' })
    try {
      const response = await agentClient.projects[':projectId'].focus.attempts[':attemptId'].$get({
        param: { projectId, attemptId },
      })
      if (!response.ok) throw await sidecarError(response)
      const { attempt } = FocusAttemptInspectResponse.assert(await response.json())
      setInspection({ kind: 'ready', attempt })
    } catch (error_) {
      setInspection({
        kind: 'error',
        message: error_ instanceof Error ? error_.message : String(error_),
      })
    }
  }

  return (
    <li>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        className="h-auto min-h-7 max-w-full whitespace-normal text-left"
        aria-expanded={inspection !== undefined}
        aria-controls={detailsId}
        disabled={inspection?.kind === 'loading'}
        onClick={() => void toggleInspect()}
      >
        {inspection ? `Close ${citation}` : `Inspect ${citation}`}
      </Button>
      <div id={detailsId}>
        <span role="status" className="text-muted-foreground">
          {inspection?.kind === 'loading' ? 'Loading attempt…' : undefined}
        </span>
        {inspection?.kind === 'error' ? (
          <p role="alert" className="text-destructive">
            {inspection.message}
          </p>
        ) : undefined}
        {inspection?.kind === 'ready' ? (
          <FocusAttemptInspectView attempt={inspection.attempt} originProjectLabel={origin} />
        ) : undefined}
      </div>
    </li>
  )
}

function ClaimRow({
  projectId,
  claim,
  onDiscussClaim,
}: {
  projectId: string
  claim: ProjectFocusClaim
  onDiscussClaim?: (payload: ProjectFocusDiscussPayload) => void
}) {
  return (
    <li className="flex flex-col gap-2 text-sm">
      <span className="text-muted-foreground">
        {projectRoleLabel(claim.role)} · {projectWorkLabel(claim.work)}
        {claim.uncertain ? ' · Uncertain' : ''}
      </span>
      <p className="whitespace-pre-wrap">{claim.text}</p>
      {claim.attemptIds.length > 0 ? (
        <ul aria-label="Cited attempts" className="flex flex-col gap-1">
          {claim.attemptIds.map((attemptId, index) => (
            <AttemptCitation
              key={attemptId}
              projectId={projectId}
              attemptId={attemptId}
              ordinal={index + 1}
              origin={
                claim.reuseOrigins?.find((entry) => entry.attemptId === attemptId)?.projectLabel
              }
            />
          ))}
        </ul>
      ) : undefined}
      {onDiscussClaim && claim.attemptIds.length > 0 ? (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="self-start"
          onClick={() =>
            onDiscussClaim({
              scope: 'project-focus',
              claimText: claim.text,
              attemptIds: claim.attemptIds,
            })
          }
        >
          Discuss in chat
        </Button>
      ) : undefined}
    </li>
  )
}

function ClaimsBlock({
  projectId,
  claims,
  onDiscussClaim,
}: {
  projectId: string
  claims: ProjectFocusClaim[]
  onDiscussClaim?: (payload: ProjectFocusDiscussPayload) => void
}) {
  if (claims.length === 0) {
    return false
  }
  return (
    <section aria-label="Claims" className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">Project progress</h3>
      <ul className="flex flex-col gap-2">
        {claims.map((claim) => (
          <ClaimRow
            key={`${claim.role}:${claim.work}:${claim.text}:${claim.attemptIds.join(',')}`}
            projectId={projectId}
            claim={claim}
            onDiscussClaim={onDiscussClaim}
          />
        ))}
      </ul>
    </section>
  )
}

function NextStepBlock({
  nextStep,
  onPractice,
  onResume,
}: {
  nextStep: NonNullable<ProjectFocusRecapData['nextStep']>
  onPractice?: () => void
  onResume?: (chatId: string) => void
}) {
  const chatId = 'chatId' in nextStep ? nextStep.chatId : undefined
  const action =
    nextStep.kind === 'resume'
      ? onResume && typeof chatId === 'string'
        ? () => onResume(chatId)
        : undefined
      : onPractice
  const actionLabel = nextStep.kind === 'resume' ? 'Resume practice' : 'Start a problem'
  return (
    <section aria-label="Next step" className="flex flex-col gap-2 rounded-md border p-3">
      <h3 className="text-sm font-medium">Next step · {nextStepKindLabel(nextStep.kind)}</h3>
      <p className="text-sm whitespace-pre-wrap">{nextStep.text}</p>
      {action && (nextStep.kind === 'resume' || nextStep.kind === 'fresh-problem') ? (
        <Button type="button" size="sm" variant="secondary" className="self-start" onClick={action}>
          {actionLabel}
        </Button>
      ) : undefined}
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
  projectId,
  error,
  recap,
  busy,
  onDiscussClaim,
  onPractice,
  onResume,
}: {
  projectId: string
  error: string | undefined
  recap: ProjectFocusRecapData | undefined
  busy: boolean
  onDiscussClaim?: (payload: ProjectFocusDiscussPayload) => void
  onPractice?: () => void
  onResume?: (chatId: string) => void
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
        <ClaimsBlock projectId={projectId} claims={recap.claims} onDiscussClaim={onDiscussClaim} />
        {recap.nextStep ? (
          <NextStepBlock nextStep={recap.nextStep} onPractice={onPractice} onResume={onResume} />
        ) : undefined}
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

/**
 * Self-fetching Project Focus card.
 *
 * @param {ProjectFocusRecapProps} props - project id and optional callbacks
 * @returns {JSX.Element} Focus card UI
 */
function ProjectFocusRecap({
  projectId,
  onDiscussClaim,
  onPractice,
  onResume,
  onReuseConfirmation,
  blockedByPractice = false,
}: ProjectFocusRecapProps) {
  const titleId = useId()
  const { busy, error, visibleRecap, generatedAt, onRefresh } = useProjectFocusRecap(projectId)

  async function handleRefresh(): Promise<void> {
    const confirmation = await onRefresh()
    if (confirmation) onReuseConfirmation?.(confirmation)
  }

  return (
    <Card aria-labelledby={titleId} className="mb-4" data-testid="project-focus-recap">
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
          disabled={busy || blockedByPractice}
          onClick={() => void handleRefresh()}
        >
          Refresh
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <FocusBody
          projectId={projectId}
          error={error}
          recap={visibleRecap}
          busy={busy}
          onDiscussClaim={onDiscussClaim}
          onPractice={onPractice}
          onResume={onResume}
        />
      </CardContent>
    </Card>
  )
}

export { ProjectFocusRecap }
export type { ProjectFocusDiscussPayload, ProjectFocusRecapProps }
