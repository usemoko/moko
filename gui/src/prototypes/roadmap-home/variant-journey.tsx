/* oxlint-disable max-lines-per-function, max-statements, import/no-namespace, unicorn/no-null, no-nested-ternary, unicorn/no-nested-ternary -- prototype surface deleted after variant selection */

import { Badge } from '@moko/ui/components/badge'
import { Separator } from '@moko/ui/components/separator'

import { countCompleted, roadmap, topics, totalTopics } from './data'
import { JourneySpine } from './journey-spine'
import { PageShell, pctOf, useRoadmapState } from './shared'

export function JourneyHome() {
  const { progress, lastVisitedId, toggleCompleted, visit } = useRoadmapState()

  const done = countCompleted(progress)
  const pct = pctOf(done, totalTopics)
  const lastVisited = topics.find((t) => t.id === lastVisitedId) ?? null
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
        <div className="mt-8">
          <JourneySpine
            progress={progress}
            lastVisitedId={lastVisitedId}
            toggleCompleted={toggleCompleted}
            visit={visit}
          />
        </div>

        {/* Footer */}
        <p className="pb-4 text-xs text-muted-foreground">
          Unlocks follow the previous-sibling rule — finish a topic to open the next one where
          required.
        </p>
      </div>
    </PageShell>
  )
}
