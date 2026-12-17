import type {
  ProjectFocusClaim,
  ProjectFocusRecap as ProjectFocusRecapData,
} from '@moko/agent-contract/focus'
import { Button } from '@moko/ui/components/button'

import { loadProjectAttempt } from './focus-recap-lib'
import { AttemptInspectPanel } from './focus/attempt-inspect-panel'
import { ClaimItem, PRACTICE_BLOCK_REASON } from './focus/claim-item'
import { claimKind } from './focus/claim-kind'
import { FocusSkeleton } from './focus/focus-skeleton'
import { ProgressHeader } from './focus/progress-header'
import { ProjectActivityBlock } from './focus/project-activity-block'
import { ReturnOffers } from './focus/return-offers'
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
  onReturn?: (tag: string) => void
  onResume?: (chatId: string) => void
  onReuseConfirmation?: (payload: ProjectFocusReuseConfirmation) => void
  blockedByPractice?: boolean
}

type Inspect = ReturnType<typeof useAttemptInspection>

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
    if (typeof chatId === 'string') {
      onResume?.(chatId)
    }
  }
  const isResume = nextStep.kind === 'resume'
  const canAct = isResume
    ? onResume !== undefined && typeof chatId === 'string'
    : Boolean(onPractice)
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
  onPractice?: () => void
  onDiscussClaim?: (payload: ProjectFocusDiscussPayload) => void
}

function ProgressSection({
  recap,
  busy,
  blocked,
  inspect,
  onRefresh,
  onPractice,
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
          {recap.sinceLastTime === undefined ? undefined : (
            <p className="mb-3 text-ui text-muted-foreground">
              Since last time: {recap.sinceLastTime}.
            </p>
          )}
          {recap.claims.length === 0 ? (
            <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed px-4 py-4">
              <p className="text-ui text-muted-foreground">
                Nothing recorded yet. Solve a problem or explain an idea in chat, and Moko notes
                what you showed.
              </p>
              {onPractice ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={blocked}
                  onClick={onPractice}
                >
                  Start a problem
                </Button>
              ) : undefined}
            </div>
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
  onReturn,
  onResume,
  onReuseConfirmation,
  blockedByPractice = false,
}: ProjectFocusRecapProps) {
  const { busy, error, visibleRecap, onRefresh } = useProjectFocusRecap(projectId)
  const inspect = useAttemptInspection((attemptId) => loadProjectAttempt(projectId, attemptId))

  const handleRefresh = async (): Promise<void> => {
    const confirmation = await onRefresh()
    if (confirmation) {
      onReuseConfirmation?.(confirmation)
    }
  }

  return (
    <div className="flex flex-col gap-8" data-testid="project-focus-recap">
      {error ? <InlineError message={error} /> : undefined}
      {visibleRecap?.nextStep ? (
        <NextStepBlock
          nextStep={visibleRecap.nextStep}
          onPractice={onPractice}
          onResume={onResume}
        />
      ) : undefined}
      <ReturnOffers
        offers={visibleRecap?.returnOffers}
        onReturn={onReturn}
        disabled={blockedByPractice}
      />
      <ProgressSection
        recap={visibleRecap}
        busy={busy}
        blocked={blockedByPractice}
        inspect={inspect}
        onRefresh={() => void handleRefresh()}
        onPractice={onPractice}
        onDiscussClaim={onDiscussClaim}
      />
      {visibleRecap ? (
        <ProjectActivityBlock activity={visibleRecap.activity} onResume={onResume} />
      ) : undefined}
      <AttemptInspectPanel inspection={inspect.inspection} onClose={inspect.handleClose} />
    </div>
  )
}

export { ProjectFocusRecap }
export type { ProjectFocusDiscussPayload, ProjectFocusRecapProps }
