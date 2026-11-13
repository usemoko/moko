/* oxlint-disable max-lines-per-function, max-statements, import/no-namespace, unicorn/no-null, no-nested-ternary, unicorn/no-nested-ternary -- prototype surface deleted after variant selection */

import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@moko/ui/components/card'
import { cn } from '@moko/ui/lib/utils'
import { Check, ChevronDown, Lock, MapPin, Play } from 'lucide-react'
import * as React from 'react'

import { groupSections, roadmap, statusOf, topics, totalTopics } from './data'
import type { MockTopic, ProgressStatus, SectionGroup } from './data'
import { PageShell, ProgressLine, TopicStatusBadge, useRoadmapState } from './shared'

export function ContinueHome() {
  const { progress, lastVisitedId, toggleCompleted, visit } = useRoadmapState()

  const done = React.useMemo(
    () => Object.values(progress).filter((s) => s === 'completed').length,
    [progress],
  )
  const pct = pctOfSafe(done, totalTopics)

  const lastVisited = React.useMemo(
    () => topics.find((t) => t.id === lastVisitedId) ?? topics.find((t) => t.type === 'topic')!,
    [lastVisitedId],
  )

  // Breadcrumb: nearest preceding section in tree order for the last-visited topic.
  const sectionLabel = React.useMemo(() => {
    if (lastVisited.type === 'section') {
      return roadmap.title
    }
    const idx = topics.indexOf(lastVisited)
    for (let i = idx; i >= 0; i--) {
      if (topics[i].type === 'section') {
        return topics[i].title
      }
    }
    return roadmap.title
  }, [lastVisited])

  // Up next: first topic after lastVisitedId not completed and not locked.
  const upNext = React.useMemo(() => {
    const start = topics.findIndex((t) => t.id === lastVisitedId)
    for (let i = start + 1; i < topics.length; i++) {
      const t = topics[i]
      if (t.type !== 'topic') {
        continue
      }
      const s = statusOf(t, progress)
      if (s !== 'completed' && s !== 'locked') {
        return t
      }
    }
    return null
  }, [lastVisitedId, progress])

  const groups = React.useMemo(() => groupSections(topics), [])

  // Default expanded: the group containing lastVisitedId.
  const lastVisitedGroupIdx = React.useMemo(
    () => groups.findIndex((g) => g.topics.some((t) => t.id === lastVisitedId)),
    [groups, lastVisitedId],
  )

  const [expanded, setExpanded] = React.useState<Set<number>>(
    () => new Set(lastVisitedGroupIdx >= 0 ? [lastVisitedGroupIdx] : []),
  )

  const toggleGroup = (i: number) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(i)) {
        next.delete(i)
      } else {
        next.add(i)
      }
      return next
    })

  return (
    <PageShell>
      <div className="mx-auto max-w-3xl px-4 pt-10 sm:px-6">
        {/* Header */}
        <header className="proto-rise">
          <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
            Roadmap
          </p>
          <h1 className="mt-2 text-left text-2xl font-semibold tracking-tight">Welcome back</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {roadmap.title} · {done} of {totalTopics} topics completed
          </p>
        </header>

        {/* Resume hero */}
        <Card
          className="proto-rise mt-6"
          style={{ '--proto-delay': '80ms' } as React.CSSProperties}
        >
          <CardHeader>
            <Badge>In progress</Badge>
            <CardAction className="text-2xl font-semibold tabular-nums">{pct}%</CardAction>
          </CardHeader>
          <div className="px-4">
            <CardTitle className="text-base">{lastVisited.title}</CardTitle>
            <CardDescription>From “{sectionLabel}”</CardDescription>
          </div>
          <CardContent className="mt-3">
            <ProgressLine pct={pct} delayMs={300} />
            <p className="mt-2 text-xs text-muted-foreground">
              {done} of {totalTopics} topics · picks up where you left off
            </p>
          </CardContent>
          <CardFooter className="flex items-center justify-between gap-3 border-t border-border px-4 py-3">
            <Button size="lg" onClick={() => visit(lastVisited)}>
              <Play /> Resume: {lastVisited.title}
            </Button>
            {upNext && (
              <Button variant="ghost" onClick={() => visit(upNext)}>
                Up next: {upNext.title}
              </Button>
            )}
          </CardFooter>
        </Card>

        {/* Full roadmap */}
        <h2
          className="proto-rise mt-10 text-xs font-medium uppercase tracking-widest text-muted-foreground"
          style={{ '--proto-delay': '160ms' } as React.CSSProperties}
        >
          Full roadmap
        </h2>

        <div
          className="proto-rise mt-3 divide-y divide-border rounded-none bg-card ring-1 ring-foreground/10"
          style={{ '--proto-delay': '220ms' } as React.CSSProperties}
        >
          {groups.map((group, i) => (
            <GroupRow
              key={group.section?.id ?? `root-${i}`}
              group={group}
              progress={progress}
              lastVisitedId={lastVisitedId}
              isExpanded={expanded.has(i)}
              onToggle={() => toggleGroup(i)}
              onToggleCompleted={toggleCompleted}
            />
          ))}
        </div>
      </div>
    </PageShell>
  )
}

function pctOfSafe(done: number, total: number): number {
  return total === 0 ? 0 : Math.round((done / total) * 100)
}

function GroupRow({
  group,
  progress,
  lastVisitedId,
  isExpanded,
  onToggle,
  onToggleCompleted,
}: {
  group: SectionGroup
  progress: Record<string, ProgressStatus>
  lastVisitedId: string
  isExpanded: boolean
  onToggle: () => void
  onToggleCompleted: (topic: MockTopic) => void
}) {
  const topicsInGroup = group.topics
  const doneInGroup = topicsInGroup.filter((t) => progress[t.id] === 'completed').length
  const groupPct =
    topicsInGroup.length === 0 ? 0 : Math.round((doneInGroup / topicsInGroup.length) * 100)

  const allDone = topicsInGroup.length > 0 && doneInGroup === topicsInGroup.length
  const anyProgress = !allDone && doneInGroup > 0

  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50"
      >
        <ChevronDown
          className={cn(
            'size-4 shrink-0 text-muted-foreground transition-transform',
            !isExpanded && '-rotate-90',
          )}
        />
        <span className="text-sm font-medium">{group.section?.title ?? 'Core concepts'}</span>
        <span className="ml-auto flex items-center gap-3">
          <span className="text-xs text-muted-foreground">
            {doneInGroup}/{topicsInGroup.length}
          </span>
          <ProgressLine pct={groupPct} className="w-24" />
          {allDone ? (
            <Badge variant="secondary">Completed</Badge>
          ) : anyProgress ? (
            <Badge>In progress</Badge>
          ) : (
            <Badge variant="outline">Not started</Badge>
          )}
        </span>
      </button>
      {isExpanded && (
        <div>
          {topicsInGroup.map((topic) => {
            const status = statusOf(topic, progress)
            const isLast = topic.id === lastVisitedId
            return (
              <div key={topic.id} className="flex items-center gap-3 py-2 pl-10 pr-4 text-sm">
                <button
                  type="button"
                  onClick={() => onToggleCompleted(topic)}
                  disabled={status === 'locked'}
                  title={status === 'locked' ? 'Complete the previous topic to unlock' : undefined}
                  className={cn(
                    'flex size-5 shrink-0 items-center justify-center rounded-full ring-1 transition-colors',
                    status === 'completed'
                      ? 'bg-primary text-primary-foreground'
                      : status === 'locked'
                        ? 'cursor-not-allowed ring-border'
                        : 'ring-border hover:ring-foreground/40',
                  )}
                >
                  {status === 'completed' ? (
                    <Check className="size-3" />
                  ) : status === 'locked' ? (
                    <Lock className="size-3 text-muted-foreground" />
                  ) : null}
                </button>
                <span
                  className={cn(
                    status === 'completed' &&
                      'text-muted-foreground line-through decoration-muted-foreground/40',
                  )}
                >
                  {topic.title}
                </span>
                {isLast && (
                  <Badge variant="ghost" className="gap-1">
                    <MapPin className="size-3" /> Last visited
                  </Badge>
                )}
                <span className="ml-auto">
                  <TopicStatusBadge status={status} />
                </span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
