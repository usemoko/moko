import { Button } from '@moko/ui/components/button'
import { Card } from '@moko/ui/components/card'
import { ArrowRight } from 'lucide-react'

export function NextStepCard({
  text,
  actionLabel,
  onAction,
  disabled,
}: {
  text: string
  actionLabel?: string
  onAction?: () => void
  disabled?: boolean
}) {
  return (
    <Card className="border-l-2 border-l-warning p-4">
      <section aria-label="Next step" className="flex flex-col gap-2">
        <p className="text-overline text-muted-foreground">Next step</p>
        <p className="text-body">{text}</p>
        {actionLabel && onAction ? (
          <div className="flex justify-end">
            <Button onClick={onAction} disabled={disabled}>
              {actionLabel}
              <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
            </Button>
          </div>
        ) : null}
      </section>
    </Card>
  )
}
