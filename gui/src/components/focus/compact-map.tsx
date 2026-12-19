import type { PathGraph, PathStep } from '@moko/agent-contract'
import { Badge } from '@moko/ui/components/badge'
import { Item, ItemContent, ItemTitle } from '@moko/ui/components/item'
import { BookOpen, FlaskConical, Hammer, PenLine } from 'lucide-react'
import { useState } from 'react'
import type { ReactNode } from 'react'

import { depthColumns, EdgeLayer, linksOf, useEdgePaths } from './milestone-map'
import type { Link } from './milestone-map'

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

type Milestone = PathGraph['milestones'][number]

function revisionMarks(graph: PathGraph, current: PathGraph | undefined) {
  if (current === undefined) {
    return { milestones: graph.milestones, added: new Set<string>(), dropped: new Set<string>() }
  }
  const proposed = new Set(graph.milestones.map((item) => item.id))
  const before = new Set(current.milestones.map((item) => item.id))
  const droppedMilestones = current.milestones.filter((item) => !proposed.has(item.id))
  return {
    milestones: [...graph.milestones, ...droppedMilestones],
    added: new Set([...proposed].filter((id) => !before.has(id))),
    dropped: new Set(droppedMilestones.map((item) => item.id)),
  }
}

function MilestoneNote({ milestone }: { milestone: Milestone }) {
  return (
    <div className="flex flex-col gap-1 text-ui">
      <p className="text-foreground">{milestone.outcome}</p>
      <p className="text-meta text-muted-foreground">Covers {milestone.conceptTags.join(', ')}</p>
      {milestone.sources.length === 0 ? (
        <p className="text-meta text-muted-foreground">No sources cited.</p>
      ) : (
        <ul aria-label="Milestone sources" className="flex flex-col gap-0.5">
          {milestone.sources.map((source) => (
            <li key={source.url}>
              <a
                className="text-meta text-primary underline"
                href={source.url}
                target="_blank"
                rel="noreferrer"
              >
                {source.title}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function CompactMap({ graph, current }: { graph: PathGraph; current?: PathGraph }) {
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined)
  const { milestones, added, dropped } = revisionMarks(graph, current)
  const { box, edges } = useEdgePaths(linksOf(milestones))
  const before = new Set(
    current === undefined ? [] : linksOf(current.milestones).map((l) => `${l.from}>${l.to}`),
  )
  const tone = (link: Link) => {
    const touchesDropped = dropped.has(link.from) || dropped.has(link.to)
    const changed =
      current !== undefined && !touchesDropped && !before.has(`${link.from}>${link.to}`)
    const touchesSelected = link.from === selectedId || link.to === selectedId
    return { dashed: touchesDropped, tinted: changed || (current === undefined && touchesSelected) }
  }
  const selected = milestones.find((item) => item.id === selectedId)
  const next = graph.milestones.find((item) => item.id === graph.suggestedNext)
  return (
    <div className="flex flex-col gap-3">
      <div aria-label="Suggested milestones" className="overflow-x-auto rounded-lg border p-2">
        <div ref={box} className="relative flex w-max min-w-full gap-8">
          <EdgeLayer edges={edges} tone={tone} />
          {depthColumns(milestones).map((column, index) => (
            <ul key={index} className="relative flex w-40 shrink-0 flex-col justify-center gap-1.5">
              {column.map((milestone) => {
                const isDropped = dropped.has(milestone.id)
                return (
                  <li key={milestone.id}>
                    <Item
                      size="xs"
                      variant="outline"
                      title={milestone.outcome}
                      data-node={milestone.id}
                      className={[
                        'bg-background',
                        milestone.id === graph.suggestedNext ? 'ring-2 ring-primary/30' : '',
                        milestone.id === selectedId ? 'border-primary' : '',
                        isDropped ? 'border-dashed opacity-50' : '',
                      ].join(' ')}
                      render={
                        <button
                          type="button"
                          aria-pressed={milestone.id === selectedId}
                          onClick={() =>
                            setSelectedId(milestone.id === selectedId ? undefined : milestone.id)
                          }
                        />
                      }
                    >
                      <ItemContent>
                        <ItemTitle
                          className={`line-clamp-2 text-meta font-normal ${isDropped ? 'line-through' : ''}`}
                        >
                          {milestone.outcome}
                        </ItemTitle>
                        {added.has(milestone.id) ? (
                          <Badge variant="outline" className="border-primary text-primary">
                            New
                          </Badge>
                        ) : undefined}
                        {isDropped ? <Badge variant="outline">Dropped</Badge> : undefined}
                      </ItemContent>
                    </Item>
                  </li>
                )
              })}
            </ul>
          ))}
        </div>
      </div>
      {selected === undefined ? undefined : <MilestoneNote milestone={selected} />}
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
