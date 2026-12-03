import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import type { ReactNode } from 'react'

interface AttemptLinksProps {
  attemptIds: string[]
  originOf?: (attemptId: string) => string | undefined
  loadingId: string | undefined
  onOpen: (attemptId: string, ordinal: number, origin: string | undefined) => void
  trailing?: ReactNode
}

export function AttemptLinks({
  attemptIds,
  originOf,
  loadingId,
  onOpen,
  trailing,
}: AttemptLinksProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {attemptIds.map((attemptId, index) => {
        const origin = originOf?.(attemptId)
        const ordinal = index + 1
        const label = origin ? `attempt ${ordinal} from ${origin}` : `attempt ${ordinal}`
        const handleOpen = (): void => onOpen(attemptId, ordinal, origin)
        return (
          <span key={attemptId} className="flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={`Inspect ${label}`}
              disabled={loadingId === attemptId}
              onClick={handleOpen}
            >
              Attempt {ordinal}
            </Button>
            {origin ? <Badge variant="secondary">From {origin}</Badge> : undefined}
          </span>
        )
      })}
      {trailing}
    </div>
  )
}
