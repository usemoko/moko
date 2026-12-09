import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from 'cn'
import type * as React from 'react'

const iconTileVariants = cva(
  'flex shrink-0 items-center justify-center rounded-md border border-border bg-muted text-muted-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      size: {
        default: "size-9 [&_svg:not([class*='size-'])]:size-4",
        sm: "size-7 [&_svg:not([class*='size-'])]:size-3.5",
      },
      tone: {
        default: '',
        accent: 'border-primary/30 bg-primary/10 text-primary',
      },
    },
    defaultVariants: { size: 'default', tone: 'default' },
  },
)

function IconTile({
  className,
  size,
  tone,
  ...props
}: React.ComponentProps<'span'> & VariantProps<typeof iconTileVariants>) {
  return (
    <span
      data-slot="icon-tile"
      aria-hidden="true"
      className={cn(iconTileVariants({ size, tone }), className)}
      {...props}
    />
  )
}

export { IconTile, iconTileVariants }
