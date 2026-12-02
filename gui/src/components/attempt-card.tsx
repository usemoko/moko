import { Badge } from '@moko/ui/components/badge'

import { ClassificationBadge } from './classification-badge'

const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

const STYLE = 'flex w-full items-center gap-2 rounded-lg border border-border bg-card p-3'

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
      {createdAt !== undefined ? (
        <span className="text-meta text-muted-foreground">{dateFormat.format(createdAt)}</span>
      ) : null}
      {originProjectLabel ? <Badge variant="secondary">From {originProjectLabel}</Badge> : null}
      {corrections > 0 ? (
        <span className="text-meta text-muted-foreground">
          {corrections} {corrections === 1 ? 'correction' : 'corrections'}
        </span>
      ) : null}
    </>
  )
  if (!onOpen) return <div className={STYLE}>{body}</div>
  return (
    <button
      type="button"
      className={`${STYLE} hover:bg-muted`}
      aria-label={`Inspect attempt: ${firstLine}`}
      onClick={onOpen}
    >
      {body}
    </button>
  )
}
