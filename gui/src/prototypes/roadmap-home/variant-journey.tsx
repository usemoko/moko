/* oxlint-disable max-lines-per-function, max-statements, import/no-namespace, unicorn/no-null, no-nested-ternary, unicorn/no-nested-ternary -- prototype surface deleted after variant selection */

import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { Separator } from '@moko/ui/components/separator'
import { cn } from '@moko/ui/lib/utils'
import { BookOpen, Check, Lock, MapPin, Play } from 'lucide-react'
import * as React from 'react'

import { countCompleted, roadmap, statusOf, topics, totalTopics } from './data'
import type { MockTopic } from './data'
import { PageShell, TopicStatusBadge, pctOf, useRoadmapState } from './shared'

export function JourneyHome() {
  const { progress, lastVisitedId, toggleCompleted, visit } = useRoadmapState()

  const done = countCompleted(progress)
  const pct = pctOf(done, totalTopics)
  const lastVisited = topics.find((t) => t.id === lastVisitedId) ?? null
  const lastVisitedIndex = topics.findIndex((t) => t.id === lastVisitedId)

  // Completed counts per section key (and for root-level topics).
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

  const sectionFullyCompleted = (section: MockTopic): boolean => {
    const counts = doneByParent.get(section.key)
    return counts !== undefined && counts.total > 0 && counts.done === counts.total
  }

  return (
    <PageShell>
      <div className="mx-auto max-w-2xl px-4 pt-10 sm:px-6">
        {/* Header */}
        <div className="proto-rise">
          <h1 className="text-left text-2xl font-semibold tracking-tight">{roadmap.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
            <Badge variant="secondary">{pct}%</Badge>
            <span className="text-xs text-muted-foreground">
              {done} of {totalTopics} topics
            </span>
            <Separator orientation="vertical" className="!h-3.5" />
            <span className="text-xs text-muted-foreground">
              Resume point: {lastVisited ? lastVisited.title : '—'}
            </span>
          </div>
        </div>

        {/* Spine */}
        <ol className="relative mt-8">
          {topics.map((topic, index) => {
            const isSection = topic.type === 'section'
            const status = statusOf(topic, progress)
            const isLast = index === topics.length - 1
            const isLastVisited = topic.id === lastVisitedId

            // Connector fill: full before the resume row, half inside it.
            let fill: 'full' | 'half' | 'none' = 'none'
            if (!isLast) {
              if (lastVisitedIndex === -1 || index < lastVisitedIndex) {
                fill = 'full'
              } else if (index === lastVisitedIndex) {
                fill = 'half'
              }
            }

            const delay = Math.min(index * 20, 400)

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
                            '--proto-delay': `${Math.min(index * 25, 500)}ms`,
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
                  <div className="flex items-baseline gap-2 pt-2">
                    <h2 className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
                      {topic.title}
                    </h2>
                    <span className="text-xs text-muted-foreground">
                      {(() => {
                        const c = doneByParent.get(topic.key)
                        return `${c?.done ?? 0}/${c?.total ?? 0}`
                      })()}
                    </span>
                  </div>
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

        {/* Footer */}
        <p className="pb-4 text-xs text-muted-foreground">
          Unlocks follow the previous-sibling rule — finish a topic to open the next one where
          required.
        </p>
      </div>
    </PageShell>
  )
}
