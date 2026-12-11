import { Button } from '@moko/ui/components/button'
import { RefreshCw } from 'lucide-react'

import { activityLabel } from '../home/activity-label'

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
  return typeof generatedAt === 'number'
    ? `Updated ${activityLabel(generatedAt).toLowerCase()}`
    : ''
}

export function ProgressHeader({
  generatedAt,
  refreshing,
  disabled,
  disabledReason,
  onRefresh,
}: ProgressHeaderProps) {
  return (
    <div className="flex min-h-7 items-center gap-3">
      <h2 className="text-heading">Progress</h2>
      <span className="flex-1 text-meta text-muted-foreground">
        {metaText(generatedAt, refreshing)}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Refresh progress"
        disabled={disabled}
        title={disabledReason ?? 'Refresh progress'}
        onClick={onRefresh}
      >
        <RefreshCw
          aria-hidden="true"
          className={refreshing ? 'animate-spin motion-reduce:animate-none' : undefined}
        />
      </Button>
    </div>
  )
}
