import { Button } from '@moko/ui/components/button'
import { ChevronRight, MessageSquare } from 'lucide-react'
import type { ReactNode } from 'react'

import { ClassificationBadge } from './classification-badge'

export interface ClaimRowProps {
  text: string
  kind: 'independent' | 'assisted' | 'uncertain'
  attemptCount: number
  expanded: boolean
  onToggle: () => void
  onDiscuss?: () => void
  children?: ReactNode
}

export function ClaimRow({
  text,
  kind,
  attemptCount,
  expanded,
  onToggle,
  onDiscuss,
  children,
}: ClaimRowProps) {
  return (
    <li className="group">
      <div className="flex items-center gap-2">
        <ClassificationBadge kind={kind} />
        <span className="text-body flex-1">{text}</span>
        <Button variant="ghost" size="sm" aria-expanded={expanded} onClick={onToggle}>
          {`${attemptCount} attempt${attemptCount === 1 ? '' : 's'}`}
          <ChevronRight
            size={16}
            strokeWidth={1.5}
            aria-hidden="true"
            className={expanded ? 'rotate-90' : undefined}
          />
        </Button>
        {onDiscuss ? (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Discuss claim"
            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
            onClick={onDiscuss}
          >
            <MessageSquare size={16} strokeWidth={1.5} aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      {expanded ? <div className="mt-2 flex flex-col gap-2 ps-6">{children}</div> : null}
    </li>
  )
}
