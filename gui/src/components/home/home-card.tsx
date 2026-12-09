import { Card } from '@moko/ui/components/card'
import { IconTile } from '@moko/ui/components/icon-tile'
import type { CSSProperties, ReactNode } from 'react'

export function HomeCard({
  onClick,
  icon,
  className,
  style,
  children,
}: {
  onClick: () => void
  icon?: ReactNode
  className?: string
  style?: CSSProperties
  children: ReactNode
}) {
  return (
    <Card
      size="sm"
      render={<button type="button" />}
      onClick={onClick}
      style={style}
      className={`h-full flex-row items-center gap-3 px-4 ${className ?? ''}`}
    >
      {icon === undefined ? undefined : <IconTile>{icon}</IconTile>}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">{children}</span>
    </Card>
  )
}
