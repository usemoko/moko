/* oxlint-disable max-lines, max-lines-per-function, max-statements, import/no-namespace, no-negated-condition, unicorn/no-negated-condition -- prototype surface deleted after variant selection */

import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import {
  Card,
  CardAction,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@moko/ui/components/card'
import { cn } from '@moko/ui/lib/utils'
import { Check, ChevronDown, Circle, Lock, MapPin, Play } from 'lucide-react'
import * as React from 'react'

import { countCompleted, groupSections, roadmap, statusOf, totalTopics, topics } from './data'
import type { MockTopic, ProgressStatus, SectionGroup } from './data'
import { PageShell, ProgressLine, pctOf, useRoadmapState } from './shared'

type SectionStatus = 'completed' | 'in_progress' | 'not_started'
type Filter = 'all' | 'in_progress' | 'completed' | 'not_started'

function sectionStatus(
  group: SectionGroup,
  progress: Record<string, ProgressStatus>,
): SectionStatus {
  const ts = group.topics
  if (ts.length > 0 && ts.every((t) => progress[t.id] === 'completed')) {
    return 'completed'
  }
  if (ts.some((t) => t.id in progress)) {
    return 'in_progress'
  }
  return 'not_started'
}

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'in_progress', label: 'In progress' },
  { key: 'completed', label: 'Completed' },
  { key: 'not_started', label: 'Not started' },
]

export function DashboardHome() {
  const { progress, lastVisitedId, toggleCompleted, visit } = useRoadmapState()
  const [filter, setFilter] = React.useState<Filter>('all')

  const groups = React.useMemo(() => groupSections(topics), [])
  const done = countCompleted(progress)
  const pct = pctOf(done, totalTopics)
  const lastVisited = topics.find((t) => t.id === lastVisitedId) ?? topics[0]

  const statusByGroup = React.useMemo(
    () => groups.map((g) => sectionStatus(g, progress)),
    [groups, progress],
  )

  const sectionGroups = groups.filter((g) => g.section !== null)
  const sectionsDone = sectionGroups.filter(
    (g) => g.topics.length > 0 && g.topics.every((t) => progress[t.id] === 'completed'),
  ).length
  const sectionsTotal = sectionGroups.length

  const counts = React.useMemo(() => {
    const c: Record<Filter, number> = {
      all: groups.length,
      in_progress: 0,
      completed: 0,
      not_started: 0,
    }
    for (const s of statusByGroup) {
      c[s] += 1
    }
    return c
  }, [groups.length, statusByGroup])

  const visible = groups.filter((_, i) => filter === 'all' || statusByGroup[i] === filter)

  const [openIds, setOpenIds] = React.useState<Set<number>>(() => {
    const idx = groups.findIndex((g) => g.topics.some((t) => t.id === lastVisitedId))
    return new Set(idx !== -1 ? [idx] : [])
  })
  const toggleOpen = (i: number) =>
    setOpenIds((prev) => {
      const next = new Set(prev)
      if (next.has(i)) {
        next.delete(i)
      } else {
        next.add(i)
      }
      return next
    })

  const globalIdx = (g: SectionGroup) => groups.indexOf(g)

  return (
    <PageShell>
      <div className="mx-auto max-w-6xl px-4 pt-10 sm:px-6">
        <div className="proto-rise flex items-end justify-between">
          <div>
            <h1 className="text-left text-2xl font-semibold tracking-tight">{roadmap.title}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{roadmap.description}</p>
          </div>
          <Button onClick={() => visit(lastVisited)}>
            <Play />
            Resume: {lastVisited.title}
          </Button>
        </div>

        <div
          className="proto-rise mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4"
          style={{ '--proto-delay': '60ms' } as React.CSSProperties}
        >
          <Card size="sm">
            <CardContent className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Topics completed</span>
              <span className="text-xl font-semibold tabular-nums">
                {done}
                <span className="text-sm font-normal text-muted-foreground"> / {totalTopics}</span>
              </span>
              <ProgressLine pct={pct} delayMs={250} />
            </CardContent>
          </Card>
          <Card size="sm">
            <CardContent className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Overall progress</span>
              <span className="text-xl font-semibold tabular-nums">{pct}%</span>
              <ProgressLine pct={pct} delayMs={300} />
            </CardContent>
          </Card>
          <Card size="sm">
            <CardContent className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Sections finished</span>
              <span className="text-xl font-semibold tabular-nums">
                {sectionsDone}
                <span className="text-sm font-normal text-muted-foreground">
                  {' '}
                  / {sectionsTotal}
                </span>
              </span>
            </CardContent>
          </Card>
          <Card size="sm">
            <CardContent className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Last visited</span>
              <span className="truncate text-sm font-medium" title={lastVisited.title}>
                {lastVisited.title}
              </span>
              <span className="text-xs text-muted-foreground">Resume point</span>
            </CardContent>
          </Card>
        </div>

        <div
          className="proto-rise mt-8 flex w-fit items-center gap-1 bg-muted/40 p-0.5 ring-1 ring-foreground/10"
          style={{ '--proto-delay': '120ms' } as React.CSSProperties}
        >
          {FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={cn(
                'h-7 rounded-none px-2.5 text-xs font-medium transition-colors',
                filter === f.key
                  ? 'bg-background text-foreground ring-1 ring-foreground/10'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {f.label} <span className="text-muted-foreground">{counts[f.key]}</span>
            </button>
          ))}
        </div>

        <div
          className="proto-rise mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
          style={{ '--proto-delay': '180ms' } as React.CSSProperties}
        >
          {visible.map((g) => {
            const i = globalIdx(g)
            const status = statusByGroup[i]
            const completedCount = g.topics.filter((t) => progress[t.id] === 'completed').length
            const firstIncomplete = g.topics.find((t) => progress[t.id] !== 'completed')
            const resumeTarget = firstIncomplete ?? g.topics[0]
            const open = openIds.has(i)
            return (
              <Card key={i} className="flex flex-col">
                <CardHeader>
                  <CardTitle className="text-sm">{g.section?.title ?? 'Core concepts'}</CardTitle>
                  <CardAction>
                    {status === 'completed' && (
                      <Badge variant="secondary">
                        <Check /> Completed
                      </Badge>
                    )}
                    {status === 'in_progress' && (
                      <Badge>
                        <Play /> In progress
                      </Badge>
                    )}
                    {status === 'not_started' && (
                      <Badge variant="outline">
                        <Circle /> Not started
                      </Badge>
                    )}
                  </CardAction>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                  <ProgressLine pct={pctOf(completedCount, g.topics.length)} delayMs={300} />
                  <span className="text-xs text-muted-foreground">
                    {completedCount} of {g.topics.length} topics
                  </span>
                </CardContent>
                <CardFooter className="flex items-center justify-between border-t border-border px-3 py-2">
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => toggleOpen(i)}
                    aria-expanded={open}
                  >
                    <ChevronDown className={cn('transition-transform', open && 'rotate-180')} />
                    Topics
                  </Button>
                  {status === 'in_progress' && (
                    <Button size="xs" onClick={() => visit(resumeTarget)}>
                      Continue
                    </Button>
                  )}
                  {status === 'not_started' && (
                    <Button variant="outline" size="xs" onClick={() => visit(resumeTarget)}>
                      Start
                    </Button>
                  )}
                  {status === 'completed' && (
                    <Button variant="ghost" size="xs" onClick={() => visit(resumeTarget)}>
                      Review
                    </Button>
                  )}
                </CardFooter>
                {open && (
                  <div className="divide-y divide-border border-t border-border">
                    {g.topics.map((t) => {
                      const st = statusOf(t, progress)
                      return (
                        <TopicRow
                          key={t.id}
                          topic={t}
                          status={st}
                          isLastVisited={t.id === lastVisitedId}
                          onToggle={() => toggleCompleted(t)}
                        />
                      )
                    })}
                  </div>
                )}
              </Card>
            )
          })}
        </div>
      </div>
    </PageShell>
  )
}

function TopicRow({
  topic,
  status,
  isLastVisited,
  onToggle,
}: {
  topic: MockTopic
  status: 'completed' | 'in_progress' | 'locked' | 'available'
  isLastVisited: boolean
  onToggle: () => void
}) {
  return (
    <div className="flex items-center gap-2 px-3 py-1.5 text-xs">
      <button
        onClick={onToggle}
        disabled={status === 'locked'}
        title={status === 'locked' ? 'Complete the previous topic to unlock' : undefined}
        className={cn(
          'flex size-4 shrink-0 items-center justify-center rounded-full transition-colors',
          status === 'completed' && 'bg-primary text-primary-foreground',
          status === 'locked' && 'cursor-not-allowed text-muted-foreground',
          (status === 'available' || status === 'in_progress') &&
            'ring-1 ring-border hover:ring-foreground/40',
        )}
      >
        {status === 'completed' && <Check className="size-2.5" />}
        {status === 'locked' && <Lock className="size-2.5" />}
      </button>
      <span
        className={cn(
          'min-w-0 flex-1 truncate',
          status === 'completed' && 'text-muted-foreground line-through',
        )}
      >
        {topic.title}
      </span>
      {isLastVisited && <MapPin className="size-3 shrink-0 text-primary" />}
    </div>
  )
}
