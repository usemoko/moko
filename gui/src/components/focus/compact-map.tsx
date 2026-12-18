import type { PathGraph, PathStep } from '@moko/agent-contract'
import { BookOpen, FlaskConical, Hammer, PenLine } from 'lucide-react'
import type { ReactNode } from 'react'

const STEP_ICON: Record<PathStep['kind'], ReactNode> = {
  practice: <FlaskConical size={14} strokeWidth={1.5} aria-hidden="true" />,
  read: <BookOpen size={14} strokeWidth={1.5} aria-hidden="true" />,
  build: <Hammer size={14} strokeWidth={1.5} aria-hidden="true" />,
  design: <PenLine size={14} strokeWidth={1.5} aria-hidden="true" />,
}

const STEP_KIND_WORDS: Record<PathStep['kind'], string> = {
  practice: 'Practice',
  read: 'Read',
  build: 'Build',
  design: 'Design',
}

function depthColumns(graph: PathGraph): PathGraph['milestones'][] {
  const byId = new Map(graph.milestones.map((item) => [item.id, item]))
  const depth = new Map<string, number>()
  const depthOf = (id: string): number => {
    const cached = depth.get(id)
    if (cached !== undefined) return cached
    const value = Math.max(-1, ...(byId.get(id)?.requires ?? []).map(depthOf)) + 1
    depth.set(id, value)
    return value
  }
  const deepest = Math.max(0, ...graph.milestones.map((item) => depthOf(item.id)))
  return Array.from({ length: deepest + 1 }, (_, index) =>
    graph.milestones.filter((item) => depthOf(item.id) === index),
  )
}

function CompactMap({ graph }: { graph: PathGraph }) {
  const next = graph.milestones.find((item) => item.id === graph.suggestedNext)
  return (
    <div className="flex flex-col gap-3">
      <div
        aria-label="Suggested milestones"
        className="flex gap-2 overflow-x-auto rounded-lg border p-2"
      >
        {depthColumns(graph).map((column, index) => (
          <ul key={index} className="flex w-40 shrink-0 flex-col gap-1.5">
            {column.map((milestone) => (
              <li
                key={milestone.id}
                title={milestone.outcome}
                className={`rounded-md border px-2 py-1 text-meta text-foreground ${milestone.id === graph.suggestedNext ? 'ring-2 ring-primary/30' : ''}`}
              >
                <span className="line-clamp-2">{milestone.outcome}</span>
              </li>
            ))}
          </ul>
        ))}
      </div>
      {next?.steps === undefined ? undefined : (
        <div className="flex flex-col gap-1">
          <p className="text-meta text-muted-foreground">Suggested next: {next.outcome}</p>
          <ol className="flex flex-col gap-1">
            {next.steps.map((step) => (
              <li key={step.id} className="flex items-start gap-2 text-ui text-muted-foreground">
                <span className="mt-0.5 shrink-0">{STEP_ICON[step.kind]}</span>
                <span>
                  <span className="text-foreground">
                    {[STEP_KIND_WORDS[step.kind], step.stage].filter(Boolean).join(' · ')}
                  </span>{' '}
                  {step.text}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  )
}

export { CompactMap }
