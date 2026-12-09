import type { IndependenceCounts } from '@moko/agent-contract/independence'
import { SectionHeader } from '@moko/ui/components/section-header'

import { InlineError } from '../inline-error'
import { useProjectIndependence } from './use-project-independence'

const SEGMENTS = [
  { key: 'independent', label: 'Independent', className: 'bg-primary' },
  { key: 'assisted', label: 'Assisted', className: 'bg-warning' },
  { key: 'revealed', label: 'Revealed', className: 'bg-muted-foreground/50' },
] as const

function totalOf(counts: IndependenceCounts): number {
  return counts.independent + counts.assisted + counts.revealed
}

function IndependenceRow({ label, counts }: { label: string; counts: IndependenceCounts }) {
  const total = totalOf(counts)
  const summary = SEGMENTS.map(({ key, label: kind }) => `${counts[key]} ${kind}`).join(' · ')
  return (
    <li className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3 text-ui">
        <span className="min-w-0 truncate">{label}</span>
        <span className="shrink-0 text-meta text-muted-foreground">{summary}</span>
      </div>
      <div aria-hidden="true" className="flex h-1.5 overflow-hidden rounded-full bg-muted">
        {SEGMENTS.map(({ key, className }) =>
          counts[key] > 0 ? (
            <span
              key={key}
              className={className}
              style={{ width: `${(counts[key] / total) * 100}%` }}
            />
          ) : undefined,
        )}
      </div>
    </li>
  )
}

export function ProjectIndependence({ projectId }: { projectId: string }) {
  const state = useProjectIndependence(projectId)
  if (state.status === 'loading') return
  if (state.status === 'error') return <InlineError message={state.error} />
  const { total, byTag, untagged } = state.data
  if (totalOf(total) === 0) return
  const tagged = byTag.filter((entry) => totalOf(entry.counts) > 0)
  return (
    <section aria-label="Independence" className="flex flex-col gap-3">
      <SectionHeader as="p" title="Independence" />
      <ul className="flex flex-col gap-3">
        <IndependenceRow label="All work" counts={total} />
        {tagged.map((entry) => (
          <IndependenceRow key={entry.tag} label={entry.tag} counts={entry.counts} />
        ))}
        {tagged.length > 0 && totalOf(untagged) > 0 ? (
          <IndependenceRow label="Untagged" counts={untagged} />
        ) : undefined}
      </ul>
    </section>
  )
}
