/* oxlint-disable max-lines-per-function, max-statements, import/no-namespace, unicorn/no-null, no-nested-ternary, unicorn/no-nested-ternary -- prototype surface deleted after variant selection */

import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { cn } from '@moko/ui/lib/utils'
import { BookOpen, Check, ChevronDown, Lock, MapPin, Play } from 'lucide-react'
import * as React from 'react'

import { groupSections, statusOf, topics } from './data'
import type { MockTopic, ProgressStatus } from './data'
import { TopicStatusBadge } from './shared'

// Synthetic header for root-level topics in collapsible mode (see below).
const CORE_CONCEPTS: MockTopic = {
  id: 'group:core-concepts',
  key: 'core-concepts',
  parentKey: null,
  type: 'section',
  title: 'Core concepts',
  unlockRule: 'always',
}

// The Journey-style roadmap: one vertical spine through every section and
// topic, filled up to the resume point. Shared by the Journey and
// Continue + Journey variants. With `collapsible`, each section folds its
// topics like an accordion (the resume point's section starts open).
export function JourneySpine({
  progress,
  lastVisitedId,
  toggleCompleted,
  visit,
  baseDelayMs = 0,
  collapsible = false,
}: {
  progress: Record<string, ProgressStatus>
  lastVisitedId: string
  toggleCompleted: (topic: MockTopic) => void
  visit: (topic: MockTopic) => void
  baseDelayMs?: number
  collapsible?: boolean
}) {
  // Collapsible mode groups rows the way the Continue accordion does: each
  // section owns every topic beneath it, and root-level topics (no section
  // ancestor) are pooled into a synthetic "Core concepts" group placed where
  // the first of them appears.
  //
  // SUGGESTION: make a section parent mandatory for every topic (DB CHECK
  // `type = 'section' OR parent_id IS NOT NULL` + seed validation + moving the
  // 7 root topics of the System Design seed into sections). The synthetic
  // group, and the reordering it causes, would then go away.
  const { order, groupOf, groupCounts } = React.useMemo(() => {
    if (!collapsible) {
      return { order: topics, groupOf: new Map<string, string>(), groupCounts: undefined }
    }
    const rows: MockTopic[] = []
    const owners = new Map<string, string>()
    const counts = new Map<string, { done: number; total: number }>()
    for (const group of groupSections(topics)) {
      const header = group.section ?? CORE_CONCEPTS
      rows.push(header)
      let done = 0
      for (const t of group.topics) {
        rows.push(t)
        owners.set(t.id, header.key)
        if (progress[t.id] === 'completed') {
          done += 1
        }
      }
      counts.set(header.key, { done, total: group.topics.length })
    }
    return { order: rows, groupOf: owners, groupCounts: counts }
  }, [collapsible, progress])

  const lastVisitedIndex = order.findIndex((t) => t.id === lastVisitedId)

  const [expanded, setExpanded] = React.useState<Set<string>>(() => {
    const resumeGroup = groupOf.get(lastVisitedId)
    return new Set(resumeGroup ? [resumeGroup] : [])
  })

  const toggleSection = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })

  // Rows on screen, keeping each row's index in the full order.
  const visible = order
    .map((topic, index) => ({ topic, index }))
    .filter(({ topic }) => {
      if (!collapsible || topic.type === 'section') {
        return true
      }
      const owner = groupOf.get(topic.id)
      return owner === undefined || expanded.has(owner)
    })

  // Completed counts per direct parent (non-collapsible Journey behaviour).
  const doneByParent = React.useMemo(() => {
    const map = new Map<string | null, { done: number; total: number }>()
    for (const t of topics) {
      if (t.type !== 'topic') {
        continue
      }
      const entry = map.get(t.parentKey) ?? { done: 0, total: 0 }
      entry.total += 1
      if (progress[t.id] === 'completed') {
        entry.done += 1
      }
      map.set(t.parentKey, entry)
    }
    return map
  }, [progress])

  const countsFor = (section: MockTopic) =>
    groupCounts ? groupCounts.get(section.key) : doneByParent.get(section.key)

  const sectionFullyCompleted = (section: MockTopic): boolean => {
    const counts = countsFor(section)
    return counts !== undefined && counts.total > 0 && counts.done === counts.total
  }

  return (
    <ol className="relative">
      {visible.map(({ topic, index }, row) => {
        const isSection = topic.type === 'section'
        const status = statusOf(topic, progress)
        const isLast = row === visible.length - 1
        const isLastVisited = topic.id === lastVisitedId
        const isOpen = expanded.has(topic.key)

        // Connector fill: full up to the resume point, half on the segment
        // that contains it (even when the resume row is folded away).
        let fill: 'full' | 'half' | 'none' = 'none'
        if (!isLast) {
          const nextIndex = visible[row + 1].index
          if (lastVisitedIndex === -1 || nextIndex <= lastVisitedIndex) {
            fill = 'full'
          } else if (index <= lastVisitedIndex) {
            fill = 'half'
          }
        }

        const delay = baseDelayMs + Math.min(index * 20, 400)

        return (
          <li
            key={topic.id}
            className="proto-rise relative grid grid-cols-[2.5rem_1fr] gap-x-4 pb-6"
            style={{ '--proto-delay': `${delay}ms` } as React.CSSProperties}
          >
            {/* Connector track in the marker column */}
            {!isLast && (
              <div
                aria-hidden="true"
                className="absolute bottom-[-0.5rem] left-[1.125rem] top-9 w-px bg-border"
              >
                {fill !== 'none' && (
                  <div
                    className="proto-grow-y w-full bg-primary"
                    style={
                      {
                        height: fill === 'half' ? '50%' : '100%',
                        '--proto-delay': `${baseDelayMs + Math.min(index * 25, 500)}ms`,
                      } as React.CSSProperties
                    }
                  />
                )}
              </div>
            )}

            {/* Marker */}
            <div className="mx-auto">
              {isSection ? (
                <div
                  className={cn(
                    'grid size-9 place-items-center rounded-none bg-card ring-1 ring-foreground/15',
                    sectionFullyCompleted(topic) && 'bg-primary text-primary-foreground',
                  )}
                >
                  <BookOpen className="size-4" />
                </div>
              ) : (
                <div className="grid size-9 place-items-center">
                  {status === 'completed' ? (
                    <div className="grid size-5 place-items-center rounded-full bg-primary text-primary-foreground">
                      <Check className="size-3" />
                    </div>
                  ) : isLastVisited ? (
                    <div className="grid size-5 place-items-center rounded-full bg-background ring-2 ring-primary">
                      <div className="size-1.5 animate-pulse rounded-full bg-primary" />
                    </div>
                  ) : status === 'locked' ? (
                    <div className="grid size-5 place-items-center rounded-full bg-background ring-1 ring-border">
                      <Lock className="size-3 text-muted-foreground" />
                    </div>
                  ) : (
                    <div className="size-5 rounded-full bg-background ring-1 ring-border" />
                  )}
                </div>
              )}
            </div>

            {/* Content */}
            {isSection ? (
              <SectionHeading
                title={topic.title}
                counts={countsFor(topic)}
                collapsible={collapsible}
                isOpen={isOpen}
                onToggle={() => toggleSection(topic.key)}
              />
            ) : (
              <div className="pt-1.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => visit(topic)}
                    className={cn(
                      'text-left text-sm transition-colors hover:text-foreground',
                      status === 'completed' && 'text-muted-foreground',
                    )}
                  >
                    {topic.title}
                  </button>
                  {isLastVisited && (
                    <Badge variant="ghost">
                      <MapPin />
                      Last visited
                    </Badge>
                  )}
                  <div className="ml-auto">
                    <TopicStatusBadge status={status} />
                  </div>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => toggleCompleted(topic)}
                    disabled={status === 'locked'}
                    title={
                      status === 'locked'
                        ? 'Complete the previous topic to unlock'
                        : 'Toggle completed'
                    }
                  >
                    <Check />
                  </Button>
                </div>
                {isLastVisited && (
                  <div className="mt-2">
                    <Button size="xs" onClick={() => visit(topic)}>
                      <Play />
                      Resume
                    </Button>
                  </div>
                )}
              </div>
            )}
          </li>
        )
      })}
    </ol>
  )
}

function SectionHeading({
  title,
  counts,
  collapsible,
  isOpen,
  onToggle,
}: {
  title: string
  counts: { done: number; total: number } | undefined
  collapsible: boolean
  isOpen: boolean
  onToggle: () => void
}) {
  const label = (
    <>
      <h3 className="text-xs font-medium uppercase tracking-widest text-muted-foreground transition-colors group-hover:text-foreground">
        {title}
      </h3>
      <span className="text-xs text-muted-foreground transition-colors group-hover:text-foreground/70">
        {counts?.done ?? 0}/{counts?.total ?? 0}
      </span>
    </>
  )
  if (!collapsible) {
    return <div className="flex items-baseline gap-2 pt-2">{label}</div>
  }
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={isOpen}
      className="group flex w-full cursor-pointer items-center gap-2 pt-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {label}
      <ChevronDown
        className={cn(
          'ml-auto size-4 shrink-0 text-muted-foreground transition-[color,transform] group-hover:text-foreground',
          !isOpen && '-rotate-90',
        )}
      />
    </button>
  )
}
