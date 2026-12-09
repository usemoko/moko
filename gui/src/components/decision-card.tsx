import { Button } from '@moko/ui/components/button'
import { Card } from '@moko/ui/components/card'
import { IconTile } from '@moko/ui/components/icon-tile'
import { ShieldCheck } from 'lucide-react'
import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'

export interface DecisionCardProps {
  title: string
  rows?: { label: string; value: ReactNode }[]
  note?: string
  primary: { label: string; onClick: () => void; disabled?: boolean; disabledReason?: string }
  secondary?: { label: string; onClick: () => void; disabled?: boolean }
  children?: ReactNode
}

function Rows({ rows }: { rows: NonNullable<DecisionCardProps['rows']> }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
      {rows.map((row) => (
        <div key={row.label} className="contents">
          <dt className="text-meta">{row.label}</dt>
          <dd className="text-ui">{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Actions({ primary, secondary }: Pick<DecisionCardProps, 'primary' | 'secondary'>) {
  const reasonId = useId()
  const showReason = primary.disabled === true && Boolean(primary.disabledReason)
  const handlePrimary = (): void => primary.onClick()
  const handleSecondary = (): void => secondary?.onClick()
  return (
    <>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          onClick={handlePrimary}
          disabled={primary.disabled}
          aria-describedby={showReason ? reasonId : undefined}
        >
          {primary.label}
        </Button>
        {secondary && (
          <Button
            type="button"
            variant="ghost"
            onClick={handleSecondary}
            disabled={secondary.disabled}
          >
            {secondary.label}
          </Button>
        )}
      </div>
      {showReason && (
        <p id={reasonId} className="text-meta">
          {primary.disabledReason}
        </p>
      )}
    </>
  )
}

export function DecisionCard({
  title,
  rows,
  note,
  primary,
  secondary,
  children,
}: DecisionCardProps) {
  const titleId = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  return (
    <Card render={<section />} aria-labelledby={titleId} className="gap-3 px-4">
      <h2
        id={titleId}
        ref={headingRef}
        tabIndex={-1}
        className="flex items-center gap-3 text-heading"
      >
        <IconTile size="sm" tone="accent">
          <ShieldCheck strokeWidth={1.5} />
        </IconTile>
        {title}
      </h2>
      {rows && rows.length > 0 && <Rows rows={rows} />}
      {children}
      {note && <p className="text-meta">{note}</p>}
      <Actions primary={primary} secondary={secondary} />
    </Card>
  )
}
