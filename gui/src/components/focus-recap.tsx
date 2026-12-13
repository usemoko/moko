import type { FocusClaim, FocusRecap as FocusRecapData } from '@moko/agent-contract/focus'

import { loadFocusAttempt } from './focus-recap-lib'
import { ActivityBlock } from './focus/activity-block'
import { AttemptInspectPanel } from './focus/attempt-inspect-panel'
import { ClaimItem } from './focus/claim-item'
import { claimKind } from './focus/claim-kind'
import { FocusSkeleton } from './focus/focus-skeleton'
import { ProgressHeader } from './focus/progress-header'
import { ReturnOffers } from './focus/return-offers'
import { useAttemptInspection } from './focus/use-attempt-inspection'
import { InlineError } from './inline-error'
import { NextStepCard } from './next-step-card'
import { useFocusRecap } from './use-focus-recap'

interface FocusDiscussPayload {
  claimText: string
  attemptIds: string[]
}

interface FocusRecapProps {
  chatId: string
  onDiscussClaim?: (payload: FocusDiscussPayload) => void
  onPractice?: () => void
  onReturn?: (tag: string) => void
  onContinue?: () => void
  chatTitle?: string
}

type Inspect = ReturnType<typeof useAttemptInspection>

function ClaimList({
  claims,
  inspect,
  onDiscussClaim,
}: {
  claims: FocusClaim[]
  inspect: Inspect
  onDiscussClaim?: (payload: FocusDiscussPayload) => void
}) {
  return (
    <ul className="flex flex-col gap-3">
      {claims.map((claim) => {
        const handleDiscuss = (): void =>
          onDiscussClaim?.({ claimText: claim.text, attemptIds: claim.attemptIds })
        return (
          <ClaimItem
            key={`${claim.text}:${claim.attemptIds.join(',')}`}
            text={claim.text}
            kind={claimKind(claim)}
            attemptIds={claim.attemptIds}
            loadingId={inspect.loadingId}
            onOpen={(id, ordinal, origin) => void inspect.handleOpen(id, ordinal, origin)}
            onDiscuss={onDiscussClaim ? handleDiscuss : undefined}
          />
        )
      })}
    </ul>
  )
}

interface ProgressProps {
  recap: FocusRecapData | undefined
  busy: boolean
  generatedAt: number | undefined
  inspect: Inspect
  onRefresh: () => void
  onDiscussClaim?: (payload: FocusDiscussPayload) => void
}

function ProgressSection({
  recap,
  busy,
  generatedAt,
  inspect,
  onRefresh,
  onDiscussClaim,
}: ProgressProps) {
  const refreshing = busy && recap !== undefined
  return (
    <section aria-label="Claims" className="flex flex-col gap-3">
      <ProgressHeader
        generatedAt={generatedAt}
        refreshing={refreshing}
        disabled={busy}
        onRefresh={onRefresh}
      />
      {recap === undefined ? (
        busy ? (
          <FocusSkeleton />
        ) : undefined
      ) : (
        <div className={refreshing ? 'opacity-60' : undefined}>
          {recap.claims.length === 0 ? (
            <p className="text-meta">
              Claims appear here as Moko records what you learn. Continue discussing this topic or
              try a practice problem.
            </p>
          ) : (
            <ClaimList claims={recap.claims} inspect={inspect} onDiscussClaim={onDiscussClaim} />
          )}
        </div>
      )}
    </section>
  )
}

function FocusRecap({
  chatId,
  onDiscussClaim,
  onPractice,
  onReturn,
  onContinue,
  chatTitle,
}: FocusRecapProps) {
  const { busy, error, visibleRecap, generatedAt, onRefresh } = useFocusRecap(chatId)
  const inspect = useAttemptInspection((attemptId) => loadFocusAttempt(chatId, attemptId))
  const nextStep = visibleRecap?.nextStep

  return (
    <div className="flex flex-col gap-8" data-testid="focus-recap">
      {error ? <InlineError message={error} /> : undefined}
      {visibleRecap ? (
        <ActivityBlock
          activity={visibleRecap.activity}
          overline="Where you left off"
          chatTitle={chatTitle}
          onContinue={visibleRecap.activity.exchange ? onContinue : undefined}
        />
      ) : undefined}
      <ProgressSection
        recap={visibleRecap}
        busy={busy}
        generatedAt={generatedAt}
        inspect={inspect}
        onRefresh={() => void onRefresh()}
        onDiscussClaim={onDiscussClaim}
      />
      {nextStep ? (
        <NextStepCard
          text={nextStep.text}
          actionLabel={onPractice ? 'Start a problem' : undefined}
          onAction={onPractice}
        />
      ) : visibleRecap?.claims.length === 0 && onPractice ? (
        <NextStepCard
          text="Try a problem based on this chat to start building your progress recap."
          actionLabel="Start a problem"
          onAction={onPractice}
        />
      ) : undefined}
      <ReturnOffers offers={visibleRecap?.returnOffers} onReturn={onReturn} />
      <AttemptInspectPanel inspection={inspect.inspection} onClose={inspect.handleClose} />
    </div>
  )
}

export { FocusRecap }
export type { FocusDiscussPayload, FocusRecapProps }
