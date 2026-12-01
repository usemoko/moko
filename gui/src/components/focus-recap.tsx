import type {
  FocusActivity,
  FocusAttemptInspect,
  FocusClaim,
  FocusNextStep,
  FocusRecap as FocusRecapData,
} from '@moko/agent-contract/focus'
import { Button } from '@moko/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@moko/ui/components/card'
import { useId, useState } from 'react'

import {
  activityKindLabel,
  formatWhen,
  loadFocusAttempt,
  nextStepKindLabel,
} from './focus-recap-lib'
import { useFocusRecap } from './use-focus-recap'

/**
 * Standalone Focus recap (#90, #91): self-fetching GET /chats/:chatId/focus;
 * inspect-in-place for cited attempts; Discuss in chat attaches claim context
 * without sending.
 */

interface FocusDiscussPayload {
  claimText: string
  attemptIds: string[]
}

interface FocusRecapProps {
  chatId: string
  /** Attach claim + attempts to the chat composer; must not send. */
  onDiscussClaim?: (payload: FocusDiscussPayload) => void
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

function AttemptInspectView({ attempt }: { attempt: FocusAttemptInspect }) {
  return (
    <div
      className="mt-2 flex flex-col gap-2 rounded-md border p-3"
      data-testid="focus-attempt-inspect"
    >
      <p className="text-sm font-medium">Problem</p>
      <p className="text-sm whitespace-pre-wrap">{attempt.statement}</p>
      <p className="text-sm font-medium">Response · {attempt.classification}</p>
      <p className="text-sm whitespace-pre-wrap">{attempt.response}</p>
      {attempt.help.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium">Help</p>
          <ul className="flex flex-col gap-1">
            {attempt.help.map((entry) => (
              <li key={`${entry.kind}:${entry.createdAt}:${entry.text}`} className="text-sm">
                <span className="text-muted-foreground">{entry.kind}: </span>
                {entry.text}
              </li>
            ))}
          </ul>
        </div>
      ) : undefined}
      {attempt.feedback ? (
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium">Feedback</p>
          <p className="text-sm whitespace-pre-wrap">{attempt.feedback.text}</p>
        </div>
      ) : undefined}
      {attempt.corrections.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium">Corrections</p>
          <ul className="flex flex-col gap-1">
            {attempt.corrections.map((correction) => (
              <li key={correction.id} className="text-sm whitespace-pre-wrap">
                {correction.text}
              </li>
            ))}
          </ul>
        </div>
      ) : undefined}
    </div>
  )
}

function ClaimRow({
  chatId,
  claim,
  onDiscussClaim,
}: {
  chatId: string
  claim: FocusClaim
  onDiscussClaim?: (payload: FocusDiscussPayload) => void
}) {
  const [open, setOpen] = useState(false)
  const [attempt, setAttempt] = useState<FocusAttemptInspect | undefined>(undefined)
  const [inspectError, setInspectError] = useState<string | undefined>(undefined)
  const [inspectBusy, setInspectBusy] = useState(false)
  const primaryAttemptId = claim.attemptIds[0]

  async function toggleInspect(): Promise<void> {
    if (open) {
      setOpen(false)
      return
    }
    if (primaryAttemptId === undefined) {
      return
    }
    setInspectBusy(true)
    setInspectError(undefined)
    try {
      const loaded = await loadFocusAttempt(chatId, primaryAttemptId)
      setAttempt(loaded)
      setOpen(true)
    } catch (error_) {
      setInspectError(error_ instanceof Error ? error_.message : String(error_))
      setOpen(true)
    } finally {
      setInspectBusy(false)
    }
  }

  return (
    <li className="flex flex-col gap-2 text-sm">
      <div className="flex flex-col gap-1">
        <p className="whitespace-pre-wrap">
          {claim.text}
          {claim.uncertain === true ? (
            <span className="text-muted-foreground"> · uncertain</span>
          ) : undefined}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={inspectBusy || primaryAttemptId === undefined}
            onClick={() => void toggleInspect()}
          >
            {open ? 'Hide attempt' : 'Inspect'}
          </Button>
          {onDiscussClaim ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() =>
                onDiscussClaim({ claimText: claim.text, attemptIds: claim.attemptIds })
              }
            >
              Discuss in chat
            </Button>
          ) : undefined}
        </div>
      </div>
      {open && inspectError ? (
        <p role="alert" className="text-destructive">
          {inspectError}
        </p>
      ) : undefined}
      {open && attempt ? <AttemptInspectView attempt={attempt} /> : undefined}
    </li>
  )
}

function ClaimsBlock({
  chatId,
  claims,
  onDiscussClaim,
}: {
  chatId: string
  claims: FocusClaim[]
  onDiscussClaim?: (payload: FocusDiscussPayload) => void
}) {
  if (claims.length === 0) {
    return false
  }
  return (
    <section aria-label="Claims" className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">Claims</h3>
      <ul className="flex flex-col gap-2">
        {claims.map((claim) => (
          <ClaimRow
            key={`${claim.text}:${claim.attemptIds.join(',')}`}
            chatId={chatId}
            claim={claim}
            onDiscussClaim={onDiscussClaim}
          />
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
  chatId,
  error,
  recap,
  busy,
  onDiscussClaim,
}: {
  chatId: string
  error: string | undefined
  recap: FocusRecapData | undefined
  busy: boolean
  onDiscussClaim?: (payload: FocusDiscussPayload) => void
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
        <ClaimsBlock chatId={chatId} claims={recap.claims} onDiscussClaim={onDiscussClaim} />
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
  chatId,
  titleId,
  busy,
  error,
  visibleRecap,
  generatedAt,
  onRefresh,
  onDiscussClaim,
}: {
  chatId: string
  titleId: string
  busy: boolean
  error: string | undefined
  visibleRecap: FocusRecapData | undefined
  generatedAt: number | undefined
  onRefresh: () => void
  onDiscussClaim?: (payload: FocusDiscussPayload) => void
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
        <FocusBody
          chatId={chatId}
          error={error}
          recap={visibleRecap}
          busy={busy}
          onDiscussClaim={onDiscussClaim}
        />
      </CardContent>
    </Card>
  )
}

/**
 * Self-fetching Focus recap for one Standalone chat id.
 *
 * @param {FocusRecapProps} props - chat id and optional discuss handler
 * @returns {JSX.Element} Focus card UI
 */
function FocusRecap({ chatId, onDiscussClaim }: FocusRecapProps) {
  const titleId = useId()
  const { busy, error, visibleRecap, generatedAt, onRefresh } = useFocusRecap(chatId)
  return (
    <FocusCard
      chatId={chatId}
      titleId={titleId}
      busy={busy}
      error={error}
      visibleRecap={visibleRecap}
      generatedAt={generatedAt}
      onRefresh={() => void onRefresh()}
      onDiscussClaim={onDiscussClaim}
    />
  )
}

export { FocusRecap }
export type { FocusDiscussPayload, FocusRecapProps }
