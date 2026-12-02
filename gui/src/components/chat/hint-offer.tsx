import { Alert, AlertDescription } from '@moko/ui/components/alert'
import { Button } from '@moko/ui/components/button'
import { Lightbulb } from 'lucide-react'

import type { PracticeAction } from '../../lib/chat'

interface HintOfferProps {
  hintId: string
  busy: boolean
  onAction: (action: PracticeAction) => void
}

export function HintOffer({ hintId, busy, onAction }: HintOfferProps) {
  const handleAccept = (): void => onAction({ action: 'accept-hint', hintId })
  const handleDecline = (): void => onAction({ action: 'decline-hint', hintId })
  return (
    <section aria-label="Hint offer">
      <Alert variant="warning">
        <Lightbulb size={16} strokeWidth={1.5} aria-hidden="true" />
        <AlertDescription>
          A hint is ready. Taking it marks this attempt as assisted.
        </AlertDescription>
        <div className="col-start-2 flex gap-2 pt-1">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={handleAccept}
          >
            Show hint
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={handleDecline}>
            Not now
          </Button>
        </div>
      </Alert>
    </section>
  )
}
