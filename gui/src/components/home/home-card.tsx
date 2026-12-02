import { Card } from '@moko/ui/components/card'
import type { CSSProperties, ReactNode } from 'react'

export function HomeCard({
  onClick,
  className,
  style,
  children,
}: {
  onClick: () => void
  className?: string
  style?: CSSProperties
  children: ReactNode
}) {
  return (
    <button type="button" onClick={onClick} className="block text-left" style={style}>
      <Card className={`h-full gap-1 p-3 hover:bg-muted ${className ?? ''}`}>{children}</Card>
    </button>
  )
}
