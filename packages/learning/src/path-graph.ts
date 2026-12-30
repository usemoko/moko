import { randomUUID } from 'node:crypto'

import { PathGraph } from '@moko/agent-contract'
import type { Milestone, PathChange, PathStep } from '@moko/agent-contract'

type StepDraft = Omit<PathStep, 'id'> & { id?: string }
type MilestoneDraft = Omit<Milestone, 'steps'> & { steps?: StepDraft[] }

interface GraphDraft {
  milestones: MilestoneDraft[]
  suggestedNext: string
}

class InvalidPathGraph extends Error {}

function validGraph(candidate: unknown): PathGraph {
  const graph: unknown = PathGraph(candidate)
  if (Array.isArray(graph))
    throw new InvalidPathGraph((graph as unknown as { summary: string }).summary)
  return graph as PathGraph
}

const newId = (prefix: string): string => `${prefix}-${randomUUID().slice(0, 8)}`

function assignIds(draft: GraphDraft, current: PathGraph | undefined): PathGraph {
  const keptMilestones = new Map(current?.milestones.map((m) => [m.id, m]) ?? [])
  const withStepKeys: PathGraph = {
    ...draft,
    milestones: draft.milestones.map(({ steps, ...m }) => ({
      ...m,
      ...(steps === undefined
        ? {}
        : { steps: steps.map((s, index) => ({ ...s, id: s.id ?? `draft-step-${index}` })) }),
    })),
  }
  validGraph(withStepKeys)
  const ids = new Map(
    draft.milestones.map((m) => [m.id, keptMilestones.has(m.id) ? m.id : newId('m')]),
  )
  const keptSteps = new Set(current?.milestones.flatMap((m) => m.steps ?? []).map((s) => s.id))
  return validGraph({
    suggestedNext: ids.get(draft.suggestedNext),
    milestones: withStepKeys.milestones.map((m) => ({
      ...m,
      id: ids.get(m.id),
      requires: m.requires.map((id) => ids.get(id)),
      ...(m.steps === undefined
        ? {}
        : { steps: m.steps.map((s) => ({ ...s, id: keptSteps.has(s.id) ? s.id : newId('s') })) }),
    })),
  })
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id))
}

function diffGraphs(current: PathGraph | undefined, next: PathGraph): PathChange[] {
  const before = new Map(current?.milestones.map((m) => [m.id, m]) ?? [])
  const changes: PathChange[] = []
  for (const milestone of next.milestones) {
    const change = (kind: PathChange['kind']) =>
      changes.push({ kind, milestoneId: milestone.id, outcome: milestone.outcome })
    const old = before.get(milestone.id)
    if (old === undefined) {
      change('added')
      continue
    }
    if (old.outcome !== milestone.outcome) change('renamed')
    if (!sameSet(old.requires, milestone.requires)) change('rewired')
    if (old.thread !== milestone.thread) change('moved')
    if (
      milestone.steps !== undefined &&
      JSON.stringify(old.steps) !== JSON.stringify(milestone.steps)
    ) {
      change('detailed')
    }
  }
  const kept = new Set(next.milestones.map((m) => m.id))
  for (const milestone of current?.milestones ?? []) {
    if (!kept.has(milestone.id)) {
      changes.push({ kind: 'dropped', milestoneId: milestone.id, outcome: milestone.outcome })
    }
  }
  return changes
}

function reaches(graph: PathGraph, from: string, target: string): boolean {
  const requires = new Map(graph.milestones.map((m) => [m.id, m.requires]))
  const seen = new Set<string>()
  const stack = [...(requires.get(from) ?? [])]
  while (stack.length > 0) {
    const id = stack.pop()!
    if (id === target) return true
    if (seen.has(id)) continue
    seen.add(id)
    stack.push(...(requires.get(id) ?? []))
  }
  return false
}

function removeMilestone(graph: PathGraph, milestoneId: string): PathGraph {
  const removed = graph.milestones.find((m) => m.id === milestoneId)
  if (removed === undefined) throw new InvalidPathGraph(`unknown milestone ${milestoneId}`)
  if (graph.suggestedNext === milestoneId) {
    throw new InvalidPathGraph('make another milestone the Suggested next before removing this one')
  }
  const rest = graph.milestones.filter((m) => m.id !== milestoneId)
  const milestones = rest.map((m) => {
    if (!m.requires.includes(milestoneId)) return m
    const merged = [
      ...new Set([...m.requires.filter((id) => id !== milestoneId), ...removed.requires]),
    ]
    const draft = {
      ...graph,
      milestones: rest.map((r) => (r.id === m.id ? { ...m, requires: merged } : r)),
    }
    const requires = merged.filter(
      (id) => !merged.some((other) => other !== id && reaches(draft, other, id)),
    )
    return { ...m, requires }
  })
  return validGraph({ ...graph, milestones })
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function heavyEdit(current: PathGraph, next: PathGraph): string | undefined {
  if (
    !same(
      current.milestones.map((m) => m.id),
      next.milestones.map((m) => m.id),
    )
  ) {
    return 'adding, removing or reordering milestones goes through the tutor'
  }
  for (const [index, milestone] of next.milestones.entries()) {
    const { steps: before, ...kept } = current.milestones[index]!
    const { steps: after, ...edited } = milestone
    if (!same(kept, edited)) return `changing ${milestone.id} goes through the tutor`
    if (before === undefined && after === undefined) continue
    if (before === undefined || after === undefined) {
      return `only renaming, removing or reordering steps of ${milestone.id} is a direct edit`
    }
    const byId = new Map(before.map((step) => [step.id, step]))
    const ids = new Set<string>()
    for (const step of after) {
      const { text: _text, ...shape } = step
      const original = byId.get(step.id)
      const { text: _originalText, ...originalShape } = original ?? step
      if (original === undefined || ids.has(step.id) || !same(shape, originalShape)) {
        return `only renaming, removing or reordering steps of ${milestone.id} is a direct edit`
      }
      ids.add(step.id)
    }
  }
  return undefined
}

export { InvalidPathGraph, assignIds, diffGraphs, heavyEdit, removeMilestone, validGraph }
export type { GraphDraft }
