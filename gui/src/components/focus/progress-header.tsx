import { Button } from '@moko/ui/components/button'

import { formatWhen } from '../focus-recap-lib'

interface ProgressHeaderProps {
  generatedAt: number | undefined
  refreshing: boolean
  disabled: boolean
  disabledReason?: string
  onRefresh: () => void
}

function metaText(generatedAt: number | undefined, refreshing: boolean): string {
  if (refreshing) {
    return 'Refreshing…'
  }
  return typeof generatedAt === 'number' ? `Updated ${formatWhen(generatedAt)}` : ''
}

export function ProgressHeader({
  generatedAt,
  refreshing,
  disabled,
  disabledReason,
  onRefresh,
}: ProgressHeaderProps) {
  return (
    <div className="flex items-baseline gap-3">
      <h2 className="text-heading">Progress</h2>
      <span className="text-meta flex-1">{metaText(generatedAt, refreshing)}</span>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={disabled}
        title={disabledReason}
        onClick={onRefresh}
      >
        Refresh
      </Button>
    </div>
  )
}
