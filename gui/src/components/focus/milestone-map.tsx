import type { PathGraph } from '@moko/agent-contract'
import { useLayoutEffect, useRef, useState } from 'react'

type Milestones = PathGraph['milestones']

interface Link {
  from: string
  to: string
}

interface Edge extends Link {
  d: string
}

interface EdgeTone {
  dashed: boolean
  tinted: boolean
}

function depthColumns(milestones: Milestones): Milestones[] {
  const byId = new Map(milestones.map((item) => [item.id, item]))
  const depth = new Map<string, number>()
  const depthOf = (id: string): number => {
    const cached = depth.get(id)
    if (cached !== undefined) return cached
    const value =
      Math.max(
        -1,
        ...(byId.get(id)?.requires ?? []).filter((required) => byId.has(required)).map(depthOf),
      ) + 1
    depth.set(id, value)
    return value
  }
  const deepest = Math.max(0, ...milestones.map((item) => depthOf(item.id)))
  return Array.from({ length: deepest + 1 }, (_, index) =>
    milestones.filter((item) => depthOf(item.id) === index),
  )
}

function linksOf(milestones: Milestones): Link[] {
  const ids = new Set(milestones.map((item) => item.id))
  return milestones.flatMap((item) =>
    item.requires.filter((from) => ids.has(from)).map((from) => ({ from, to: item.id })),
  )
}

function curve(from: DOMRect, to: DOMRect, base: DOMRect): string {
  const x1 = from.right - base.left
  const y1 = from.top + from.height / 2 - base.top
  const x2 = to.left - base.left
  const y2 = to.top + to.height / 2 - base.top
  const mx = (x1 + x2) / 2
  return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`
}

function useEdgePaths(links: readonly Link[]) {
  const box = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState<Edge[]>([])
  const key = JSON.stringify(links)
  useLayoutEffect(() => {
    const root = box.current
    if (root === null) return
    const wanted = JSON.parse(key) as Link[]
    const measure = (): void => {
      const base = root.getBoundingClientRect()
      const rects = new Map<string, DOMRect>()
      for (const node of root.querySelectorAll<HTMLElement>('[data-node]')) {
        if (node.dataset.node !== undefined)
          rects.set(node.dataset.node, node.getBoundingClientRect())
      }
      setEdges(
        wanted.flatMap((link) => {
          const from = rects.get(link.from)
          const to = rects.get(link.to)
          return from === undefined || to === undefined
            ? []
            : [{ ...link, d: curve(from, to, base) }]
        }),
      )
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    for (const node of root.querySelectorAll('[data-node]')) observer.observe(node)
    return () => observer.disconnect()
  }, [key])
  return { box, edges }
}

function EdgeLayer({ edges, tone }: { edges: readonly Edge[]; tone: (edge: Link) => EdgeTone }) {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full overflow-visible"
    >
      {edges.map((edge) => {
        const { dashed, tinted } = tone(edge)
        return (
          <path
            key={`${edge.from}>${edge.to}`}
            d={edge.d}
            fill="none"
            strokeWidth={1.5}
            strokeDasharray={dashed ? '4 4' : undefined}
            className={tinted ? 'stroke-primary/60' : 'stroke-border'}
          />
        )
      })}
    </svg>
  )
}

export { depthColumns, EdgeLayer, linksOf, useEdgePaths }
export type { Link }
