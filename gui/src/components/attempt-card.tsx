import { Badge } from '@moko/ui/components/badge'
import { Item } from '@moko/ui/components/item'

import { ClassificationBadge } from './classification-badge'

const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

export function AttemptCard({
  statement,
  classification,
  createdAt,
  originProjectLabel,
  correctionCount,
  onOpen,
}: {
  statement: string
  classification: 'independent' | 'assisted'
  createdAt?: number
  originProjectLabel?: string
  correctionCount?: number
  onOpen?: () => void
}) {
  const firstLine = statement.split('\n')[0] ?? ''
  const corrections = correctionCount ?? 0
  const body = (
    <>
      <span className="text-body line-clamp-1 min-w-0 flex-1 text-start">{firstLine}</span>
      <ClassificationBadge kind={classification} />
      {createdAt === undefined ? null : (
        <span className="text-meta text-muted-foreground">{dateFormat.format(createdAt)}</span>
      )}
      {originProjectLabel ? <Badge variant="secondary">From {originProjectLabel}</Badge> : null}
      {corrections > 0 ? (
        <span className="text-meta text-muted-foreground">
          {corrections} {corrections === 1 ? 'correction' : 'corrections'}
        </span>
      ) : null}
    </>
  )
  if (!onOpen) {
    return (
      <Item variant="outline" className="flex-nowrap bg-card">
        {body}
      </Item>
    )
  }
  return (
    <Item
      variant="outline"
      className="flex-nowrap bg-card"
      render={<button type="button" />}
      aria-label={`Inspect attempt: ${firstLine}`}
      onClick={onOpen}
    >
      {body}
    </Item>
  )
}
