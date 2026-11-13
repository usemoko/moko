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
import { Play } from 'lucide-react'
import * as React from 'react'

import { roadmap, statusOf, topics, totalTopics } from './data'
import { JourneySpine } from './journey-spine'
import { PageShell, ProgressLine, useRoadmapState } from './shared'

export function ContinueJourneyHome() {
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

        <div className="mt-6">
          <JourneySpine
            progress={progress}
            lastVisitedId={lastVisitedId}
            toggleCompleted={toggleCompleted}
            visit={visit}
            baseDelayMs={220}
            collapsible
          />
        </div>

        {/* Prototype note */}
        <p className="pb-4 text-xs text-muted-foreground">
          Prototype note: topics with no section are pooled into “Core concepts”, which moves them
          out of tree order. Suggestion: make a section parent mandatory for every topic (schema
          check + seed fix) so this grouping isn't needed.
        </p>
      </div>
    </PageShell>
  )
}

function pctOfSafe(done: number, total: number): number {
  return total === 0 ? 0 : Math.round((done / total) * 100)
}
