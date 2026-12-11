import { Card } from '@moko/ui/components/card'
import { IconTile } from '@moko/ui/components/icon-tile'
import { motion } from 'motion/react'
import type { CSSProperties, ReactNode } from 'react'

import { transition } from '../../lib/motion'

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
      render={
        <motion.button type="button" whileTap={{ scale: 0.98 }} transition={transition.fast} />
      }
      onClick={onClick}
      style={style}
      className={`h-full flex-row items-center gap-3 px-4 ${className ?? ''}`}
    >
      {icon === undefined ? undefined : <IconTile>{icon}</IconTile>}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">{children}</span>
    </Card>
  )
}
