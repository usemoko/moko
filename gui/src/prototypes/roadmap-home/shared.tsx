/* oxlint-disable import/group-exports, import/no-namespace, unicorn/switch-case-braces -- prototype surface deleted after variant selection */

import { Badge } from '@moko/ui/components/badge'
import { cn } from '@moko/ui/lib/utils'
import { Check, Circle, Lock, Play } from 'lucide-react'
import * as React from 'react'

import { initialLastVisitedId, initialProgress, statusOf } from './data'
import type { MockTopic, ProgressStatus, TopicDisplayStatus } from './data'

export function PageShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-10 flex h-12 items-center justify-between border-b border-border bg-background/80 px-4 backdrop-blur sm:px-6">
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold tracking-tight">moko</span>
          <span aria-hidden="true" className="h-4 w-px bg-border" />
          <span className="text-xs font-medium text-foreground">Roadmaps</span>
        </div>
        <div
          aria-label="Account"
          className="grid size-7 place-items-center rounded-full bg-primary text-xs font-medium text-primary-foreground"
        >
          M
        </div>
      </header>
      <main className="pb-28">{children}</main>
    </div>
  )
}

export function ProgressLine({
  pct,
  delayMs = 0,
  className,
}: {
  pct: number
  delayMs?: number
  className?: string
}) {
  return (
    <div className={cn('h-1 w-full overflow-hidden bg-muted', className)}>
      <div
        className="proto-grow-x h-full bg-primary transition-[width] duration-200 ease-out"
        style={
          {
            width: `${pct}%`,
            '--proto-delay': `${delayMs}ms`,
          } as React.CSSProperties
        }
      />
    </div>
  )
}

export function TopicStatusBadge({ status }: { status: TopicDisplayStatus }) {
  switch (status) {
    case 'completed': {
      return (
        <Badge variant="secondary">
          <Check />
          Completed
        </Badge>
      )
    }
    case 'in_progress': {
      return (
        <Badge variant="default">
          <Play />
          In progress
        </Badge>
      )
    }
    case 'locked': {
      return (
        <Badge variant="ghost">
          <Lock />
          Locked
        </Badge>
      )
    }
    case 'available': {
      return (
        <Badge variant="outline">
          <Circle />
          Not started
        </Badge>
      )
    }
  }
}

export function useRoadmapState(): {
  progress: Record<string, ProgressStatus>
  lastVisitedId: string
  toggleCompleted: (topic: MockTopic) => void
  visit: (topic: MockTopic) => void
} {
  const [progress, setProgress] = React.useState<Record<string, ProgressStatus>>(initialProgress)
  const [lastVisitedId, setLastVisitedId] = React.useState<string>(initialLastVisitedId)

  const toggleCompleted = React.useCallback(
    (topic: MockTopic) => {
      if (statusOf(topic, progress) === 'locked') {
        return
      }
      setProgress((prev) => {
        const next = { ...prev }
        if (next[topic.id] === 'completed') {
          delete next[topic.id]
        } else {
          next[topic.id] = 'completed'
        }
        return next
      })
    },
    [progress],
  )

  const visit = React.useCallback((topic: MockTopic) => {
    setLastVisitedId(topic.id)
    setProgress((prev) => (topic.id in prev ? prev : { ...prev, [topic.id]: 'in_progress' }))
  }, [])

  return { progress, lastVisitedId, toggleCompleted, visit }
}

export function pctOf(done: number, total: number): number {
  if (total === 0) {
    return 0
  }
  return Math.round((done / total) * 100)
}
