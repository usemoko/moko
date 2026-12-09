import { cn } from 'cn'
import type * as React from 'react'

function SectionHeader({
  title,
  as: Heading = 'h2',
  action,
  className,
  ...props
}: Omit<React.ComponentProps<'div'>, 'title'> & {
  title: React.ReactNode
  as?: 'h2' | 'h3' | 'p'
  action?: React.ReactNode
}) {
  return (
    <div
      data-slot="section-header"
      className={cn('flex min-h-7 items-center justify-between gap-2', className)}
      {...props}
    >
      <Heading className="text-overline text-muted-foreground">{title}</Heading>
      {action}
    </div>
  )
}

export { SectionHeader }
