import type { DatabaseSync } from 'node:sqlite'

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

import { createPathMarks } from './path-marks.js'
import {
  isDemonstrated,
  isIndependentSolve,
  normalizeConceptTag,
  projectScopeState,
} from './scope-state.js'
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
  stepAttempts: (
    milestoneId: string,
    stepId: string,
    tags: readonly string[],
  ) => readonly ScopeAttempt[]
  marked: (kind: MarkTargetKind, id: string) => boolean
}

const FINISHED: ReadonlySet<StepState> = new Set(['solved', 'ticked'])

function buildStage(milestone: Milestone, step: PathStep): number {
  const steps = milestone.steps ?? []
  let stage = 0
  for (let index = steps.indexOf(step) - 1; steps[index]?.kind === 'build'; index -= 1) stage += 1
  return stage
}

function stepProgress(milestone: Milestone, step: PathStep, facts: ProgressFacts): StepProgress {
  if (step.kind === 'read' || step.kind === 'design') {
    return { id: step.id, state: facts.marked('step', step.id) ? 'ticked' : 'not-started' }
  }
  const own = normalized(step.conceptTags)
  const tags = own.length > 0 ? own : normalized(milestone.conceptTags)
  const attempts = facts.stepAttempts(milestone.id, step.id, tags)
  const solves = attempts.flatMap((attempt, index) => (attempt.outcome === 'solved' ? [index] : []))
  const stage = step.kind === 'build' ? buildStage(milestone, step) : 0
  const startedAfter = stage === 0 ? -1 : solves[stage - 1]
  let state: StepState = 'not-started'
  if (solves.length > stage) state = 'solved'
  else if (startedAfter !== undefined && attempts.length > startedAfter + 1) state = 'attempted'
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

function stepsSince(db: DatabaseSync, projectId: string): Map<string, number> {
  const rows = db
    .prepare(
      `SELECT graph, changed_at FROM project_path_history
       WHERE project_id = ? AND graph IS NOT NULL ORDER BY id ASC`,
    )
    .all(projectId) as { graph: string; changed_at: number }[]
  const since = new Map<string, number>()
  for (const row of rows) {
    const graph = JSON.parse(row.graph) as PathGraph
    for (const step of graph.milestones.flatMap((m) => m.steps ?? [])) {
      if (!since.has(step.id)) since.set(step.id, row.changed_at)
    }
  }
  return since
}

interface ProblemOrigin {
  id: string
  created_at: number
  milestone_id: string | null
  planning: number
}

function projectPathProgress(db: DatabaseSync, projectId: string, graph: PathGraph): PathProgress {
  const state = projectScopeState(db, { kind: 'project', id: projectId })
  const byTag = new Map(state.byTag.map((entry) => [entry.tag, entry.attempts]))
  const marked = createPathMarks(db).marked(projectId)
  const since = stepsSince(db, projectId)
  const origins = new Map(
    (
      db
        .prepare(
          `SELECT p.id, p.created_at, c.milestone_id, d.chat_id IS NOT NULL AS planning
           FROM practice_problems p JOIN chats c ON c.id = p.chat_id
           LEFT JOIN direction_plans d ON d.chat_id = c.id
           WHERE c.project_id = ?`,
        )
        .all(projectId) as unknown as ProblemOrigin[]
    ).map((row) => [row.id, row]),
  )
  return deriveProgress(graph, {
    attemptsOn: (tag) => byTag.get(tag) ?? [],
    stepAttempts: (milestoneId, stepId, tags) => {
      const existed = since.get(stepId)
      const madeForStep = (attempt: ScopeAttempt) => {
        const origin = origins.get(attempt.problemId)
        if (origin === undefined || origin.planning === 1) return false
        return (
          origin.milestone_id === milestoneId ||
          (existed !== undefined && origin.created_at >= existed)
        )
      }
      const unique = new Map(
        tags.flatMap((tag) => byTag.get(tag) ?? []).map((attempt) => [attempt.attemptId, attempt]),
      )
      return [...unique.values()]
        .filter(madeForStep)
        .sort((a, b) => origins.get(a.problemId)!.created_at - origins.get(b.problemId)!.created_at)
    },
    marked: (kind, id) => marked.has(`${kind}:${id}`),
  })
}

export { deriveProgress, projectPathProgress }
export type { ProgressFacts }
