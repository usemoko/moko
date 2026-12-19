import type {
  MarkTargetKind,
  Milestone,
  MilestoneProgress,
  PathGraph,
  PathProgress,
  PathStep,
  StepProgress,
  StepState,
} from '@moko/agent-contract'

import { isDemonstrated, isIndependentSolve, normalizeConceptTag } from './scope-state.js'
import type { ScopeAttempt } from './scope-state.js'

type TagAttempts = (tag: string) => readonly ScopeAttempt[]

function normalized(raw: readonly string[]): string[] {
  const tags = raw.map(normalizeConceptTag)
  return [...new Set(tags.filter((tag) => tag !== undefined))]
}

function everDemonstrated(attempts: readonly ScopeAttempt[]): boolean {
  return attempts.some((_, index) => isDemonstrated(attempts.slice(0, index + 1)))
}

function lapseWords(attempts: readonly ScopeAttempt[]): string {
  const latest = attempts.findLast((attempt) => !isIndependentSolve(attempt))
  if (latest?.outcome === 'partial') return 'were partial'
  if (latest?.outcome === 'not_yet') return "weren't solved yet"
  if (latest?.outcome === 'solved') return 'needed help'
  return 'have no outcome yet'
}

function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

function lapseLine(lapsed: readonly string[], attemptsOn: TagAttempts): string | undefined {
  const groups = Map.groupBy(lapsed, (tag) => lapseWords(attemptsOn(tag)))
  const lines = [...groups].map(([words, tags]) => `Recent attempts on ${joinNames(tags)} ${words}`)
  return lines.length === 0 ? undefined : lines.join('. ')
}

interface ProgressFacts {
  attemptsOn: TagAttempts
  marked: (kind: MarkTargetKind, id: string) => boolean
}

const FINISHED: ReadonlySet<StepState> = new Set(['solved', 'ticked'])

function stepProgress(milestone: Milestone, step: PathStep, facts: ProgressFacts): StepProgress {
  if (step.kind === 'read' || step.kind === 'design') {
    return { id: step.id, state: facts.marked('step', step.id) ? 'ticked' : 'not-started' }
  }
  const own = normalized(step.conceptTags)
  const tags = own.length > 0 ? own : normalized(milestone.conceptTags)
  const attempts = tags.flatMap((tag) => facts.attemptsOn(tag))
  let state: StepState = 'not-started'
  if (attempts.some((attempt) => attempt.outcome === 'solved')) state = 'solved'
  else if (attempts.length > 0) state = 'attempted'
  return { id: step.id, state }
}

function deriveProgress(graph: PathGraph, facts: ProgressFacts): PathProgress {
  const { attemptsOn, marked } = facts
  const evidence = new Map(
    graph.milestones.map((milestone) => {
      const tags = normalized(milestone.conceptTags)
      const demonstratedTags = tags.filter((tag) => isDemonstrated(attemptsOn(tag)))
      const missingTags = tags.filter((tag) => !demonstratedTags.includes(tag))
      const lapsed = missingTags.filter((tag) => everDemonstrated(attemptsOn(tag)))
      return [
        milestone.id,
        {
          shown: tags.length > 0 && missingTags.length === 0,
          demonstratedTags,
          missingTags,
          lapse: lapseLine(lapsed, attemptsOn),
        },
      ] as const
    }),
  )
  const shown = (id: string) => evidence.get(id)?.shown === true
  const movedOn = (id: string) => marked('milestone', id)
  const passed = (id: string) => shown(id) || movedOn(id)
  const milestones = graph.milestones.map((milestone): MilestoneProgress => {
    const { demonstratedTags, missingTags, lapse } = evidence.get(milestone.id)!
    const after = milestone.requires.filter((id) => !passed(id))
    const available = after.length === 0
    const isShown = shown(milestone.id)
    let status: MilestoneProgress['status'] = 'after'
    if (isShown) status = 'shown'
    else if (movedOn(milestone.id)) status = 'moved-on-not-shown'
    else if (milestone.id === graph.suggestedNext) status = 'suggested-next'
    else if (available) status = 'available'
    return {
      id: milestone.id,
      status,
      shown: isShown,
      movedOn: movedOn(milestone.id),
      available,
      demonstratedTags,
      missingTags,
      ...(lapse === undefined ? {} : { lapse }),
      after,
      ...(milestone.steps === undefined
        ? {}
        : { steps: milestone.steps.map((step) => stepProgress(milestone, step, facts)) }),
    }
  })
  const suggested = milestones.find((m) => m.id === graph.suggestedNext)
  const nextStep = suggested?.steps?.find((step) => !FINISHED.has(step.state))
  return {
    milestones,
    ...(nextStep === undefined ? {} : { nextStepId: nextStep.id }),
    ...whatsNext(graph, passed, shown),
  }
}

function whatsNext(
  graph: PathGraph,
  passed: (id: string) => boolean,
  shown: (id: string) => boolean,
): Pick<PathProgress, 'pickNext' | 'endOfPath'> {
  const open = graph.milestones.filter((m) => !passed(m.id))
  if (open.length === 0) {
    return {
      endOfPath: { notShown: graph.milestones.filter((m) => !shown(m.id)).map((m) => m.id) },
    }
  }
  if (!passed(graph.suggestedNext)) return {}
  const candidates = open.filter((m) => m.requires.every(passed))
  const opens = (id: string) =>
    open.filter(
      (m) => m.requires.includes(id) && m.requires.every((req) => req === id || passed(req)),
    )
  let preselected = candidates[0]!
  for (const candidate of candidates) {
    if (opens(candidate.id).length > opens(preselected.id).length) preselected = candidate
  }
  const named = opens(preselected.id).map((m) => m.outcome)
  return {
    pickNext: {
      milestoneIds: candidates.map((m) => m.id),
      preselected: preselected.id,
      reason: named.length === 0 ? 'Next in the drafted order' : `Opens ${joinNames(named)}`,
    },
  }
}

export { deriveProgress }
export type { ProgressFacts }
