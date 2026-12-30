import type { ChatSummary, Project } from '@moko/agent-contract'
import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { Item, ItemContent, ItemDescription, ItemTitle } from '@moko/ui/components/item'
import { SectionHeader } from '@moko/ui/components/section-header'
import { useState } from 'react'

import { graphThreads, threadNexts } from '../../lib/threads'
import { useWorkspace } from '../../lib/workspace'
import { activityLabel, lastActive } from '../home/activity-label'

export function ThreadSections({ project, chats }: { project: Project; chats: ChatSummary[] }) {
  const { updateDirection } = useWorkspace()
  const [busy, setBusy] = useState(false)
  const graph = project.graph
  if (graph === undefined) return undefined
  const threads = graphThreads(graph)
  if (threads.length < 2) return undefined
  const progressFor = (id: string) => project.progress?.milestones.find((item) => item.id === id)
  const nexts = threadNexts(graph, progressFor)
  const rows = threads.map((thread) => {
    const own = graph.milestones.filter((m) => m.thread === thread)
    const ids = new Set(own.map((m) => m.id))
    const touched = Math.max(
      0,
      ...chats
        .filter(
          (chat) =>
            chat.thread === thread || (chat.milestoneId !== undefined && ids.has(chat.milestoneId)),
        )
        .map(lastActive),
    )
    const shown = own.filter((m) => progressFor(m.id)?.shown === true).length
    const next = own.find((m) => m.id === nexts.get(thread))
    return { thread, total: own.length, shown, next, touched }
  })
  const stalest = rows.reduce((a, b) => (b.touched < a.touched ? b : a)).thread

  const workOn = (milestoneId: string): void => {
    setBusy(true)
    updateDirection(project.id, { ...graph, suggestedNext: milestoneId }).finally(() =>
      setBusy(false),
    )
  }

  return (
    <section aria-label="Threads" className="flex flex-col gap-2">
      <SectionHeader as="p" title="Threads" />
      <div className="grid gap-2 sm:grid-cols-2">
        {rows.map((row) => {
          const current = row.next?.id === graph.suggestedNext
          return (
            <Item key={row.thread} variant="outline" size="xs" className="flex-wrap items-start">
              <ItemContent>
                <div className="flex flex-wrap items-center gap-2">
                  <ItemTitle className="text-ui">{row.thread}</ItemTitle>
                  {row.thread === stalest ? (
                    <Badge variant="outline">Longest since you worked on it</Badge>
                  ) : undefined}
                </div>
                <ItemDescription className="text-meta">
                  {row.shown} of {row.total} milestones shown
                  {row.touched === 0 ? ' · not started' : ` · ${activityLabel(row.touched)}`}
                </ItemDescription>
                <p className="text-ui">
                  {row.next === undefined
                    ? 'Nothing open on this thread.'
                    : `Next: ${row.next.outcome}`}
                </p>
              </ItemContent>
              {row.next === undefined || current ? undefined : (
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => workOn(row.next?.id ?? graph.suggestedNext)}
                >
                  Work on this
                </Button>
              )}
              {current ? <Badge variant="secondary">Suggested next</Badge> : undefined}
            </Item>
          )
        })}
      </div>
    </section>
  )
}
