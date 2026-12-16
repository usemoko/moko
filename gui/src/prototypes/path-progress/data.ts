import { useState } from 'react'

export type StepKind = 'practice' | 'read' | 'build' | 'design'

export interface Step {
  id: string
  kind: StepKind
  text: string
  stage?: string
}

export interface Milestone {
  id: string
  outcome: string
  conceptTags: string[]
  requires: string[]
  source?: string
  steps?: Step[]
}

export const PROJECT = {
  title: 'Python',
  goal: 'Move into data engineering by building batch pipelines in PySpark',
}

export const MILESTONES: Milestone[] = [
  {
    id: 'm1',
    outcome: 'Write iterators and generators that stay lazy',
    conceptTags: ['generators', 'lazy evaluation'],
    requires: [],
  },
  {
    id: 'm3',
    outcome: 'Group and aggregate records without pandas',
    conceptTags: ['grouping', 'aggregation'],
    requires: [],
  },
  {
    id: 'm2',
    outcome: 'Stream large files in chunks',
    conceptTags: ['file streaming', 'generators'],
    requires: ['m1'],
  },
  {
    id: 'm4',
    outcome: "Explain Spark's execution model: transformations, actions and the DAG",
    conceptTags: ['spark dag', 'lazy evaluation'],
    requires: ['m1'],
    source: 'Zaharia et al., Resilient Distributed Datasets (NSDI 2012)',
    steps: [
      {
        id: 's1',
        kind: 'read',
        text: 'Read §2 of the RDD paper: why transformations are lazy',
      },
      {
        id: 's2',
        kind: 'practice',
        text: 'Predict which lines of a PySpark script start a job',
      },
      {
        id: 's3',
        kind: 'build',
        text: 'Toy lazy DataFrame that records map and filter',
        stage: 'Stage 1 of 3',
      },
      {
        id: 's4',
        kind: 'build',
        text: 'Make collect() run the recorded plan',
        stage: 'Stage 2 of 3',
      },
      {
        id: 's5',
        kind: 'design',
        text: 'Sketch where your toy would need a shuffle',
      },
    ],
  },
  {
    id: 'm5',
    outcome: 'Join DataFrames and reason about shuffles',
    conceptTags: ['joins', 'shuffles'],
    requires: ['m3'],
  },
  {
    id: 'm7',
    outcome: 'Test pipeline code with pytest and small fixtures',
    conceptTags: ['pytest fixtures', 'data contracts'],
    requires: ['m3'],
  },
  {
    id: 'm6',
    outcome: 'Partition output and pick a file layout (Parquet)',
    conceptTags: ['partitioning', 'parquet'],
    requires: ['m2', 'm4'],
    source: 'Apache Parquet docs: File format',
  },
  {
    id: 'm8',
    outcome: 'Ship a batch pipeline end to end',
    conceptTags: ['pipeline design'],
    requires: ['m5', 'm6', 'm7'],
  },
]

const DEMONSTRATED = new Set([
  'generators',
  'lazy evaluation',
  'grouping',
  'aggregation',
  'pytest fixtures',
])

export const LAPSED: Record<string, string> = {
  joins: 'Recent attempts on joins were partial',
}

export const STEP_ATTEMPTS: Record<string, 'attempted' | 'solved'> = {
  s2: 'solved',
  s3: 'attempted',
}

export const byId = (id: string): Milestone => {
  const m = MILESTONES.find((x) => x.id === id)
  if (!m) throw new Error(id)
  return m
}

export const short = (id: string): string => {
  const names: Record<string, string> = {
    m1: 'Generators',
    m2: 'Streaming files',
    m3: 'Grouping',
    m4: 'Spark execution model',
    m5: 'Joins and shuffles',
    m6: 'Partitioning',
    m7: 'Testing pipelines',
    m8: 'End-to-end pipeline',
  }
  return names[id] ?? id
}

export const isDemonstrated = (tag: string): boolean => DEMONSTRATED.has(tag)

export type Status = 'shown' | 'moved-on' | 'disagree' | 'suggested' | 'available' | 'later'

export interface Derived {
  shown: boolean
  movedOn: boolean
  available: boolean
  status: Status
  demonstrated: string[]
  missing: string[]
}

export function usePathState() {
  const [movedOn, setMovedOn] = useState<Set<string>>(() => new Set(['m2', 'm3']))
  const [ticks, setTicks] = useState<Set<string>>(() => new Set(['s1']))
  const [suggested, setSuggested] = useState('m4')
  const [toast, setToast] = useState<string | undefined>(undefined)

  const derive = (id: string): Derived => {
    const m = byId(id)
    const demonstrated = m.conceptTags.filter(isDemonstrated)
    const missing = m.conceptTags.filter((t) => !isDemonstrated(t))
    const shown = missing.length === 0
    const mo = movedOn.has(id)
    const available = m.requires.every((r) => {
      const rm = byId(r)
      return rm.conceptTags.every(isDemonstrated) || movedOn.has(r)
    })
    let status: Status
    if (shown) status = 'shown'
    else if (mo) status = 'disagree'
    else if (id === suggested) status = 'suggested'
    else if (available) status = 'available'
    else status = 'later'
    return { shown, movedOn: mo, available, status, demonstrated, missing }
  }

  const toggleMovedOn = (id: string): void =>
    setMovedOn((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const toggleTick = (id: string): void =>
    setTicks((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const say = (text: string): void => {
    setToast(text)
    window.setTimeout(() => setToast((t) => (t === text ? undefined : t)), 2600)
  }

  const stepState = (s: Step): 'solved' | 'attempted' | 'ticked' | undefined =>
    s.kind === 'practice' || s.kind === 'build'
      ? STEP_ATTEMPTS[s.id]
      : ticks.has(s.id)
        ? 'ticked'
        : undefined

  const firstUntouched = (): Step | undefined =>
    byId(suggested).steps?.find((s) => stepState(s) === undefined)

  return {
    derive,
    toggleMovedOn,
    toggleTick,
    stepState,
    suggested,
    setSuggested,
    firstUntouched,
    toast,
    say,
  }
}

export type PathState = ReturnType<typeof usePathState>

export function depthOf(id: string): number {
  const m = byId(id)
  return m.requires.length === 0 ? 0 : 1 + Math.max(...m.requires.map(depthOf))
}
