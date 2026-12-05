import { Button } from '@moko/ui/components/button'
import { Item, ItemActions, ItemContent, ItemFooter, ItemMedia } from '@moko/ui/components/item'
import type { ReactNode } from 'react'
import { useState } from 'react'

interface TeachingCueProps {
  role: 'status' | 'note'
  label: string
  children: ReactNode
  icon?: ReactNode
  muted?: boolean
  action?: ReactNode
  undo?: () => unknown
  footer?: ReactNode
}

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason)
}

function TeachingCue({
  role,
  label,
  children,
  icon,
  muted = false,
  action,
  undo,
  footer,
}: TeachingCueProps) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  const handleUndo = (): void => {
    if (undo === undefined) return
    setPending(true)
    setError(undefined)
    new Promise((resolve) => resolve(undo()))
      .catch((reason: unknown) => setError(messageOf(reason)))
      .finally(() => setPending(false))
  }

  return (
    <Item
      role={role}
      aria-label={label}
      variant={muted ? 'muted' : 'outline'}
      size="xs"
      className="text-meta"
    >
      {icon === undefined ? undefined : <ItemMedia>{icon}</ItemMedia>}
      <ItemContent className="min-w-0 text-muted-foreground">{children}</ItemContent>
      {action === undefined && undo === undefined ? undefined : (
        <ItemActions>
          {action}
          {undo === undefined ? undefined : (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={pending}
              aria-busy={pending}
              onClick={handleUndo}
            >
              Undo
            </Button>
          )}
        </ItemActions>
      )}
      {footer === undefined && error === undefined ? undefined : (
        <ItemFooter className="flex-col items-start">
          {footer}
          {error === undefined ? undefined : (
            <p role="status" className="text-destructive">
              Couldn't undo: {error}
            </p>
          )}
        </ItemFooter>
      )}
    </Item>
  )
}

export { TeachingCue }
