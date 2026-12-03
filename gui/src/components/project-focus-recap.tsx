import { FocusAttemptInspectResponse } from '@moko/agent-contract/focus'
import type {
  FocusAttemptInspect,
  ProjectFocusClaim,
  ProjectFocusRecap as ProjectFocusRecapData,
} from '@moko/agent-contract/focus'
import { Button } from '@moko/ui/components/button'

import { agentClient, sidecarError } from '../lib/agent-client'
import { ActivityBlock } from './focus/activity-block'
import { AttemptInspectPanel } from './focus/attempt-inspect-panel'
import { ClaimItem, PRACTICE_BLOCK_REASON } from './focus/claim-item'
import { claimKind } from './focus/claim-kind'
import { FocusSkeleton } from './focus/focus-skeleton'
import { ProgressHeader } from './focus/progress-header'
import { useAttemptInspection } from './focus/use-attempt-inspection'
import { InlineError } from './inline-error'
import { NextStepCard } from './next-step-card'
import { useProjectFocusRecap } from './use-project-focus-recap'
import type { ProjectFocusReuseConfirmation } from './use-project-focus-recap'

interface ProjectFocusDiscussPayload {
  scope: 'project-focus'
  claimText: string
  attemptIds: string[]
}

interface ProjectFocusRecapProps {
  projectId: string
  onDiscussClaim?: (payload: ProjectFocusDiscussPayload) => void
  onPractice?: () => void
  onResume?: (chatId: string) => void
  onReuseConfirmation?: (payload: ProjectFocusReuseConfirmation) => void
  onEditGoal?: () => void
  blockedByPractice?: boolean
}

type Inspect = ReturnType<typeof useAttemptInspection>

async function loadProjectAttempt(
  projectId: string,
  attemptId: string,
): Promise<FocusAttemptInspect> {
  const response = await agentClient.projects[':projectId'].focus.attempts[':attemptId'].$get({
    param: { projectId, attemptId },
  })
  if (!response.ok) throw await sidecarError(response)
  return FocusAttemptInspectResponse.assert(await response.json()).attempt
}

function GoalBlock({ goal, onEdit }: { goal: string; onEdit?: () => void }) {
  return (
    <section aria-label="Goal" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-overline text-muted-foreground">Goal</p>
        {onEdit ? (
          <Button type="button" variant="ghost" size="sm" onClick={onEdit}>
            Edit
          </Button>
        ) : undefined}
      </div>
      <p className="text-title whitespace-pre-wrap">{goal}</p>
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
  const handleResume = (): void => {
    if (typeof chatId === 'string') onResume?.(chatId)
  }
  const isResume = nextStep.kind === 'resume'
  const canAct = isResume ? onResume !== undefined && typeof chatId === 'string' : !!onPractice
  const actionable = isResume || nextStep.kind === 'fresh-problem'
  return (
    <NextStepCard
      text={nextStep.text}
      actionLabel={
        actionable && canAct ? (isResume ? 'Resume practice' : 'Start a problem') : undefined
      }
      onAction={isResume ? handleResume : onPractice}
    />
  )
}

function ClaimList({
  claims,
  inspect,
  blocked,
  onDiscussClaim,
}: {
  claims: ProjectFocusClaim[]
  inspect: Inspect
  blocked: boolean
  onDiscussClaim?: (payload: ProjectFocusDiscussPayload) => void
}) {
  return (
    <ul className="flex flex-col gap-3">
      {claims.map((claim) => {
        const hasAttempts = claim.attemptIds.length > 0
        const handleDiscuss = (): void =>
          onDiscussClaim?.({
            scope: 'project-focus',
            claimText: claim.text,
            attemptIds: claim.attemptIds,
          })
        return (
          <ClaimItem
            key={`${claim.role}:${claim.work}:${claim.text}:${claim.attemptIds.join(',')}`}
            text={claim.text}
            kind={claimKind(claim)}
            attemptIds={claim.attemptIds}
            originOf={(id) =>
              claim.reuseOrigins?.find((entry) => entry.attemptId === id)?.projectLabel
            }
            loadingId={inspect.loadingId}
            onOpen={(id, ordinal, origin) => void inspect.handleOpen(id, ordinal, origin)}
            onDiscuss={onDiscussClaim && hasAttempts ? handleDiscuss : undefined}
            discussBlocked={blocked && hasAttempts}
          />
        )
      })}
    </ul>
  )
}

interface ProgressProps {
  recap: ProjectFocusRecapData | undefined
  busy: boolean
  blocked: boolean
  inspect: Inspect
  onRefresh: () => void
  onDiscussClaim?: (payload: ProjectFocusDiscussPayload) => void
}

function ProgressSection({
  recap,
  busy,
  blocked,
  inspect,
  onRefresh,
  onDiscussClaim,
}: ProgressProps) {
  const refreshing = busy && recap !== undefined
  return (
    <section aria-label="Claims" className="flex flex-col gap-3">
      <ProgressHeader
        generatedAt={recap?.generatedAt ?? undefined}
        refreshing={refreshing}
        disabled={busy || blocked}
        disabledReason={blocked ? PRACTICE_BLOCK_REASON : undefined}
        onRefresh={onRefresh}
      />
      {recap === undefined ? (
        busy ? (
          <FocusSkeleton />
        ) : undefined
      ) : (
        <div className={refreshing ? 'opacity-60' : undefined}>
          {recap.claims.length === 0 ? (
            <p className="text-meta">No progress recorded yet.</p>
          ) : (
            <ClaimList
              claims={recap.claims}
              inspect={inspect}
              blocked={blocked}
              onDiscussClaim={onDiscussClaim}
            />
          )}
        </div>
      )}
    </section>
  )
}

function ProjectFocusRecap({
  projectId,
  onDiscussClaim,
  onPractice,
  onResume,
  onReuseConfirmation,
  onEditGoal,
  blockedByPractice = false,
}: ProjectFocusRecapProps) {
  const { busy, error, visibleRecap, onRefresh } = useProjectFocusRecap(projectId)
  const inspect = useAttemptInspection((attemptId) => loadProjectAttempt(projectId, attemptId))

  const handleRefresh = async (): Promise<void> => {
    const confirmation = await onRefresh()
    if (confirmation) onReuseConfirmation?.(confirmation)
  }

  return (
    <div className="flex flex-col gap-8" data-testid="project-focus-recap">
      {error ? <InlineError message={error} /> : undefined}
      {visibleRecap ? <GoalBlock goal={visibleRecap.goal} onEdit={onEditGoal} /> : undefined}
      {visibleRecap?.nextStep ? (
        <NextStepBlock
          nextStep={visibleRecap.nextStep}
          onPractice={onPractice}
          onResume={onResume}
        />
      ) : undefined}
      <ProgressSection
        recap={visibleRecap}
        busy={busy}
        blocked={blockedByPractice}
        inspect={inspect}
        onRefresh={() => void handleRefresh()}
        onDiscussClaim={onDiscussClaim}
      />
      {visibleRecap ? (
        <ActivityBlock activity={visibleRecap.activity} overline="Recent activity" />
      ) : undefined}
      <AttemptInspectPanel inspection={inspect.inspection} onClose={inspect.handleClose} />
    </div>
  )
}

export { ProjectFocusRecap }
export type { ProjectFocusDiscussPayload, ProjectFocusRecapProps }
