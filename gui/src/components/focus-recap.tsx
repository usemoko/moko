import type {
  FocusActivity,
  FocusClaim,
  FocusNextStep,
  FocusRecap as FocusRecapData,
} from '@moko/agent-contract/focus'
import { Button } from '@moko/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@moko/ui/components/card'
import { useId } from 'react'

import { activityKindLabel, formatWhen, nextStepKindLabel } from './focus-recap-lib'
import { useFocusRecap } from './use-focus-recap'

/**
 * Standalone Focus recap (#90): self-fetching GET /chats/:chatId/focus on
 * mount and chat change; Refresh POSTs /focus/refresh, waits for SSE
 * done/error, then reloads. Refresh failure leaves the stored recap visible.
 */

interface FocusRecapProps {
  chatId: string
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

function ClaimsBlock({ claims }: { claims: FocusClaim[] }) {
  if (claims.length === 0) {
    return false
  }
  return (
    <section aria-label="Claims" className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">Claims</h3>
      <ul className="flex flex-col gap-2">
        {claims.map((claim) => (
          <li key={`${claim.text}:${claim.attemptIds.join(',')}`} className="text-sm">
            {claim.text}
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

function FocusUpdatedDescription({ generatedAt }: { generatedAt: number | undefined }) {
  if (typeof generatedAt === 'number') {
    return <>Where you left off · updated {formatWhen(generatedAt)}</>
  }
  return <>Where you left off</>
}

function FocusBody({
  error,
  recap,
  busy,
}: {
  error: string | undefined
  recap: FocusRecapData | undefined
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

function FocusCard({
  titleId,
  busy,
  error,
  visibleRecap,
  generatedAt,
  onRefresh,
}: {
  titleId: string
  busy: boolean
  error: string | undefined
  visibleRecap: FocusRecapData | undefined
  generatedAt: number | undefined
  onRefresh: () => void
}) {
  return (
    <Card aria-labelledby={titleId} data-testid="focus-recap">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-1">
            <CardTitle>
              <h2 id={titleId}>Focus</h2>
            </CardTitle>
            <CardDescription>
              <FocusUpdatedDescription generatedAt={generatedAt} />
            </CardDescription>
          </div>
          <Button type="button" variant="secondary" disabled={busy} onClick={onRefresh}>
            Refresh
          </Button>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <FocusBody error={error} recap={visibleRecap} busy={busy} />
      </CardContent>
    </Card>
  )
}

/**
 * Self-fetching Focus recap for one Standalone chat id.
 *
 * @param {FocusRecapProps} props - chat id to load
 * @param {string} props.chatId - Standalone chat id
 * @returns {JSX.Element} Focus card UI
 */
function FocusRecap({ chatId }: FocusRecapProps) {
  const titleId = useId()
  const { busy, error, visibleRecap, generatedAt, onRefresh } = useFocusRecap(chatId)
  return (
    <FocusCard
      titleId={titleId}
      busy={busy}
      error={error}
      visibleRecap={visibleRecap}
      generatedAt={generatedAt}
      onRefresh={() => void onRefresh()}
    />
  )
}

export { FocusRecap }
export type { FocusRecapProps }
