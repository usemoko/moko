import { Button } from '@moko/ui/components/button'
import { Card } from '@moko/ui/components/card'
import { IconTile } from '@moko/ui/components/icon-tile'
import { SectionHeader } from '@moko/ui/components/section-header'
import { ArrowRight, Target } from 'lucide-react'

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
    <Card className="px-4">
      <section aria-label="Next step" className="flex flex-col gap-2">
        <SectionHeader as="p" title="Next step" />
        <div className="flex items-start gap-3">
          <IconTile tone="accent">
            <Target strokeWidth={1.5} />
          </IconTile>
          <p className="text-body min-w-0 flex-1 self-center">{text}</p>
        </div>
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
