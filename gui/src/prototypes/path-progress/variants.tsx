import { Item, ItemContent, ItemTitle } from '@moko/ui/components/item'
import { SectionHeader } from '@moko/ui/components/section-header'
import { ChevronRight } from 'lucide-react'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'

import { MILESTONES, byId, depthOf, short } from './data'
import type { PathState, Status } from './data'
import { DirectionHeader, MilestoneDetail, Relations, StatusBadge, statusLabel } from './parts'

const ORDERED = [...MILESTONES].sort((a, b) => depthOf(a.id) - depthOf(b.id))

function Dot({ status }: { status: Status }) {
  const cls: Record<Status, string> = {
    shown: 'bg-foreground border-foreground',
    'moved-on': 'bg-muted-foreground border-muted-foreground',
    disagree: 'border-muted-foreground border-dashed bg-background',
    suggested: 'border-primary bg-primary/20 ring-4 ring-primary/15',
    available: 'border-muted-foreground bg-background',
    later: 'border-border border-dashed bg-background',
  }
  return <span className={`size-3 shrink-0 rounded-full border-2 ${cls[status]}`} />
}

function ListRows({ s, dense }: { s: PathState; dense: boolean }) {
  const [open, setOpen] = useState<string | undefined>(undefined)
  return (
    <ol className="flex flex-col">
      {ORDERED.map((m, i) => {
        const d = s.derive(m.id)
        const isNext = m.id === s.suggested
        const expanded = isNext || open === m.id
        const depth = depthOf(m.id)
        const newLayer = i > 0 && depthOf(ORDERED[i - 1]!.id) !== depth
        return (
          <li key={m.id} className={`flex gap-3 ${newLayer ? 'pt-1' : ''}`}>
            <div className="flex w-3 flex-col items-center pt-1.5">
              <Dot status={d.status} />
              {i < ORDERED.length - 1 ? <span className="mt-1 w-px flex-1 bg-border" /> : undefined}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5 pb-4">
              <button
                type="button"
                className="flex cursor-pointer flex-wrap items-center gap-2 text-start"
                aria-expanded={expanded}
                onClick={() => setOpen(open === m.id ? undefined : m.id)}
              >
                <span
                  className={`${dense ? 'text-ui' : 'text-body'} ${d.status === 'later' ? 'text-muted-foreground' : ''}`}
                >
                  {m.outcome}
                </span>
                <StatusBadge m={m} d={d} />
              </button>
              {expanded ? (
                <MilestoneDetail id={m.id} s={s} dense={dense} relations />
              ) : dense ? undefined : (
                <Relations m={m} />
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

export function ListPage({ s }: { s: PathState }) {
  return (
    <section aria-label="Direction" className="flex max-w-2xl flex-col gap-4">
      <DirectionHeader />
      <ListRows s={s} dense={false} />
    </section>
  )
}

export function ListPanel({ s }: { s: PathState }) {
  return (
    <section aria-label="Direction" className="flex flex-col gap-3">
      <DirectionHeader compact />
      <ListRows s={s} dense />
    </section>
  )
}

interface Edge {
  from: string
  to: string
  d: string
  dashed: boolean
}

function GraphMap({
  s,
  vertical,
  selected,
  onSelect,
}: {
  s: PathState
  vertical: boolean
  selected: string
  onSelect: (id: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState<Edge[]>([])
  const layers: string[][] = []
  for (const m of ORDERED) (layers[depthOf(m.id)] ??= []).push(m.id)

  const sRef = useRef(s)
  sRef.current = s
  const key = MILESTONES.map((m) => s.derive(m.id).status).join()
  const measure = useCallback((): void => {
    const s = sRef.current
    const root = box.current
    if (!root) return
    const base = root.getBoundingClientRect()
    const rect = (id: string): DOMRect | undefined =>
      root.querySelector(`[data-node="${id}"]`)?.getBoundingClientRect()
    const out: Edge[] = []
    for (const m of MILESTONES)
      for (const r of m.requires) {
        const a = rect(r)
        const b = rect(m.id)
        if (!a || !b) continue
        let path: string
        if (vertical) {
          const x1 = a.left + a.width / 2 - base.left
          const y1 = a.bottom - base.top
          const x2 = b.left + b.width / 2 - base.left
          const y2 = b.top - base.top
          const my = (y1 + y2) / 2
          path = `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`
        } else {
          const x1 = a.right - base.left
          const y1 = a.top + a.height / 2 - base.top
          const x2 = b.left - base.left
          const y2 = b.top + b.height / 2 - base.top
          const mx = (x1 + x2) / 2
          path = `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`
        }
        const from = s.derive(r)
        out.push({ from: r, to: m.id, d: path, dashed: !(from.shown || from.movedOn) })
      }
    setEdges(out)
  }, [key, vertical])

  useLayoutEffect(() => {
    measure()
    const ro = new ResizeObserver(measure)
    if (box.current) ro.observe(box.current)
    return () => ro.disconnect()
  }, [measure])

  return (
    <div
      ref={box}
      className={`relative flex ${vertical ? 'flex-col gap-6' : 'flex-row gap-10'} rounded-lg border border-border p-4`}
    >
      <svg
        className="pointer-events-none absolute inset-0 size-full overflow-visible"
        aria-hidden="true"
      >
        {edges.map((e) => (
          <path
            key={`${e.from}-${e.to}`}
            d={e.d}
            fill="none"
            className={
              e.to === selected || e.from === selected ? 'stroke-primary/60' : 'stroke-border'
            }
            strokeWidth={1.5}
            strokeDasharray={e.dashed ? '4 4' : undefined}
          />
        ))}
      </svg>
      {layers.map((ids, depth) => (
        <div
          key={depth}
          className={`relative flex ${vertical ? 'flex-row flex-wrap justify-center gap-2' : 'flex-1 flex-col justify-center gap-3'}`}
        >
          {ids.map((id) => {
            const m = byId(id)
            const d = s.derive(id)
            const sel = id === selected
            return (
              <button
                key={id}
                type="button"
                data-node={id}
                onClick={() => onSelect(id)}
                aria-pressed={sel}
                className={`flex cursor-pointer flex-col items-start gap-1 rounded-lg border bg-background text-start transition-colors hover:bg-muted ${vertical ? 'max-w-[8.5rem] px-2 py-1.5' : 'px-3 py-2'} ${sel ? 'border-primary' : d.status === 'later' ? 'border-dashed border-border' : 'border-border'} ${d.status === 'suggested' ? 'ring-4 ring-primary/15' : ''}`}
              >
                <span className={`text-ui ${d.status === 'later' ? 'text-muted-foreground' : ''}`}>
                  {vertical ? short(id) : m.outcome}
                </span>
                <span className="text-meta text-muted-foreground">{statusLabel(m, d)}</span>
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}

function MapDetail({ id, s, dense }: { id: string; s: PathState; dense: boolean }) {
  const m = byId(id)
  const d = s.derive(id)
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className={dense ? 'text-ui' : 'text-body'}>{m.outcome}</p>
        <StatusBadge m={m} d={d} />
      </div>
      <MilestoneDetail id={id} s={s} dense={dense} relations={false} />
    </div>
  )
}

function MapBody({ s, vertical }: { s: PathState; vertical: boolean }) {
  const [selected, setSelected] = useState(s.suggested)
  return (
    <>
      <GraphMap s={s} vertical={vertical} selected={selected} onSelect={setSelected} />
      <MapDetail id={selected} s={s} dense={vertical} />
      {selected === s.suggested ? undefined : (
        <button
          type="button"
          onClick={() => setSelected(s.suggested)}
          className="flex cursor-pointer items-center gap-1 self-start text-meta text-muted-foreground hover:text-foreground"
        >
          Back to the suggested next <ChevronRight size={12} aria-hidden="true" />
        </button>
      )}
    </>
  )
}

export function MapPage({ s }: { s: PathState }) {
  return (
    <section aria-label="Direction" className="flex flex-col gap-4">
      <DirectionHeader />
      <MapBody s={s} vertical={false} />
    </section>
  )
}

export function MapPanel({ s }: { s: PathState }) {
  return (
    <section aria-label="Direction" className="flex flex-col gap-3">
      <DirectionHeader compact />
      <MapBody s={s} vertical />
    </section>
  )
}

function Band({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <SectionHeader as="p" title={title} />
      {children}
    </div>
  )
}

function FoldRow({ id, s, dense }: { id: string; s: PathState; dense: boolean }) {
  const [open, setOpen] = useState(false)
  const m = byId(id)
  const d = s.derive(id)
  return (
    <div className="flex flex-col gap-2">
      <Item
        size="xs"
        variant={open ? 'muted' : 'default'}
        render={<button type="button" aria-expanded={open} onClick={() => setOpen(!open)} />}
      >
        <ItemContent>
          <ItemTitle className={`${dense ? 'text-ui' : 'text-body'} font-normal`}>
            {m.outcome}
          </ItemTitle>
          {d.status === 'later' || d.status === 'disagree' ? (
            <span className="text-meta text-muted-foreground">{statusLabel(m, d)}</span>
          ) : undefined}
        </ItemContent>
        <ChevronRight
          size={14}
          aria-hidden="true"
          className={`text-muted-foreground transition-transform ${open ? 'rotate-90' : ''}`}
        />
      </Item>
      {open ? (
        <div className="ps-3">
          <MilestoneDetail id={id} s={s} dense={dense} />
        </div>
      ) : undefined}
    </div>
  )
}

function Frontier({ s, dense }: { s: PathState; dense: boolean }) {
  const all = ORDERED.map((m) => ({ m, d: s.derive(m.id) }))
  const next = byId(s.suggested)
  const nd = s.derive(next.id)
  const open = all.filter((x) => x.d.status === 'available')
  const behind = all.filter((x) => x.d.status === 'shown' || x.d.status === 'disagree')
  const later = all.filter((x) => x.d.status === 'later')
  return (
    <div className="flex flex-col gap-6">
      <Band title="Up next">
        <div className="flex flex-col gap-3 rounded-lg border border-border p-4">
          <div className="flex flex-col gap-1">
            <p className={dense ? 'text-ui' : 'text-heading'}>{next.outcome}</p>
            <Relations m={next} />
          </div>
          {nd.shown ? (
            <p className="text-meta text-muted-foreground">
              Shown already. The tutor will suggest the next milestone.
            </p>
          ) : (
            <>
              <MilestoneDetail id={next.id} s={s} dense={dense} relations={false} />
            </>
          )}
        </div>
      </Band>
      {open.length > 0 ? (
        <Band title="Also open">
          {open.map((x) => (
            <FoldRow key={x.m.id} id={x.m.id} s={s} dense={dense} />
          ))}
        </Band>
      ) : undefined}
      {later.length > 0 ? (
        <Band title="Further on">
          {later.map((x) => (
            <FoldRow key={x.m.id} id={x.m.id} s={s} dense={dense} />
          ))}
        </Band>
      ) : undefined}
      {behind.length > 0 ? (
        <Band title="Behind you">
          {behind
            .sort((a, b) => Number(b.d.status === 'disagree') - Number(a.d.status === 'disagree'))
            .map((x) => (
              <FoldRow key={x.m.id} id={x.m.id} s={s} dense={dense} />
            ))}
        </Band>
      ) : undefined}
    </div>
  )
}

export function FrontierPage({ s }: { s: PathState }) {
  return (
    <section aria-label="Direction" className="flex max-w-2xl flex-col gap-4">
      <DirectionHeader />
      <Frontier s={s} dense={false} />
    </section>
  )
}

export function FrontierPanel({ s }: { s: PathState }) {
  return (
    <section aria-label="Direction" className="flex flex-col gap-3">
      <DirectionHeader compact />
      <Frontier s={s} dense />
    </section>
  )
}
