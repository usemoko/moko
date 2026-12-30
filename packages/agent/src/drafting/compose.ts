import { StepKind, graphProblem } from '@moko/agent-contract'
import type { MilestoneSource, PathGraph } from '@moko/agent-contract'
import type { GraphDraft } from '@moko/learning'
import { type } from 'arktype'

import { tagOf } from './brief.js'
import type { Brief, BriefSource } from './brief.js'

const DraftStep = type({
  kind: StepKind,
  text: 'string > 0',
  'conceptTags?': 'string[]',
  'files?': 'string[]',
})

const DraftMilestone = type({
  id: 'string > 0',
  outcome: 'string > 0',
  concepts: 'string[]',
  'source?': 'string',
  'steps?': DraftStep.array(),
  'thread?': 'string',
  'end?': 'boolean',
})

const DraftOutput = type({
  milestones: DraftMilestone.array(),
  suggestedNext: 'string > 0',
  reason: 'string > 0',
  'newConcepts?': type({ tag: 'string > 0', 'summary?': 'string', requires: 'string[]' }).array(),
})

const StepsOutput = type({ steps: DraftStep.array() })

type DraftStep = typeof DraftStep.infer
type DraftOutput = typeof DraftOutput.infer
type StepDraft = NonNullable<GraphDraft['milestones'][number]['steps']>[number]

const MIN_STEPS = 2
const MAX_STEPS = 6
const MIN_STAGES = 2
const MAX_STAGES = 5
const MAX_REQUIRES = 4

class DraftProblem extends Error {}

function composeSteps(
  steps: readonly DraftStep[],
  milestoneTags: readonly string[],
  feasible: boolean,
  inRepo = false,
): StepDraft[] {
  if (steps.length < MIN_STEPS || steps.length > MAX_STEPS) {
    throw new DraftProblem(`give ${MIN_STEPS}-${MAX_STEPS} steps, not ${steps.length}`)
  }
  const drill = (s: DraftStep): boolean => s.kind === 'practice' || (s.kind === 'build' && !inRepo)
  if (!feasible && steps.some(drill)) {
    throw new DraftProblem(
      inRepo
        ? 'a source that fails the feasibility test gets no Practice steps'
        : 'a source that fails the feasibility test gets Read and Design steps only',
    )
  }
  const builds = steps.filter((s) => s.kind === 'build').length
  if (builds > 0 && (builds < MIN_STAGES || builds > MAX_STAGES)) {
    throw new DraftProblem(`a Build has ${MIN_STAGES}-${MAX_STAGES} stages, not ${builds}`)
  }
  const filesOf = (step: DraftStep): string[] => [
    ...new Set((step.files ?? []).map((f) => f.trim()).filter((f) => f !== '')),
  ]
  if (inRepo && steps.some((s) => s.kind === 'build' && filesOf(s).length === 0)) {
    throw new DraftProblem('an in-repo Build step names the files it changes')
  }
  let stage = 0
  return steps.map((step) => {
    const own = (step.conceptTags ?? []).map(tagOf).filter((tag) => milestoneTags.includes(tag))
    return {
      kind: step.kind,
      text: step.text.trim(),
      conceptTags: own.length > 0 ? [...new Set(own)] : [...milestoneTags],
      ...(step.kind === 'build' ? { stage: `Stage ${++stage} of ${builds}` } : {}),
      ...(inRepo && step.kind === 'build' ? { repo: { files: filesOf(step) } } : {}),
    }
  })
}

function withoutImplied(requires: Map<string, Set<string>>): Map<string, string[]> {
  const reaches = (from: string, target: string): boolean => {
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
  return new Map(
    [...requires].map(([id, direct]) => [
      id,
      [...direct].filter((target) => ![...direct].some((o) => o !== target && reaches(o, target))),
    ]),
  )
}

function milestoneSource(source: BriefSource): MilestoneSource[] {
  if (source.url === undefined) return []
  return [
    {
      url: source.url,
      title: source.title,
      ...(source.author === undefined ? {} : { author: source.author }),
      ...(source.date === undefined ? {} : { date: source.date }),
      kind: source.kind,
    },
  ]
}

function threadEnds(
  output: DraftOutput,
  requires: Map<string, Set<string>>,
  threads: readonly string[],
): Map<string, string> {
  const byName = new Map(threads.map((name) => [name.toLowerCase(), name]))
  const threadOf = new Map<string, string>()
  for (const m of output.milestones) {
    const name = m.thread === undefined ? undefined : byName.get(m.thread.trim().toLowerCase())
    if (name === undefined) {
      throw new DraftProblem(`milestone ${m.id} needs one of the threads: ${threads.join(', ')}`)
    }
    threadOf.set(m.id, name)
  }
  for (const name of threads) {
    const own = output.milestones.filter((m) => threadOf.get(m.id) === name)
    if (own.length === 0) throw new DraftProblem(`thread ${name} has no milestones`)
    const ends = own.filter((m) => m.end === true)
    if (ends.length !== 1)
      throw new DraftProblem(`mark exactly one end milestone for thread ${name}`)
    const end = ends[0]!.id
    const needed = new Set([...requires.values()].flatMap((set) => [...set]))
    for (const m of own) {
      if (m.id !== end && !needed.has(m.id)) requires.get(end)!.add(m.id)
    }
  }
  return threadOf
}

function composeGraph(
  brief: Brief,
  output: DraftOutput,
  current?: PathGraph,
  inRepo = false,
  threads: readonly string[] = [],
): GraphDraft {
  const known = new Set(brief.concepts.map((c) => c.tag))
  const owner = new Map<string, string>()
  for (const milestone of output.milestones) {
    const tags = milestone.concepts.map(tagOf)
    for (const tag of tags) {
      if (!known.has(tag)) throw new DraftProblem(`concept ${tag} is not in the brief`)
      if (owner.has(tag)) throw new DraftProblem(`concept ${tag} is in two milestones`)
      owner.set(tag, milestone.id)
    }
  }
  const requires = new Map(output.milestones.map((m) => [m.id, new Set<string>()]))
  for (const edge of brief.edges) {
    const from = owner.get(edge.concept)
    const to = owner.get(edge.requires)
    if (from !== undefined && to !== undefined && from !== to) requires.get(from)!.add(to)
  }
  const threadOf = threads.length >= 2 ? threadEnds(output, requires, threads) : undefined
  const cycle = graphProblem({
    suggestedNext: output.suggestedNext,
    milestones: [...requires].map(([id, set]) => ({ id, requires: [...set] })),
  })
  if (cycle !== undefined) throw new DraftProblem(cycle)
  const reduced = withoutImplied(requires)
  const crowded = [...reduced].find(([, direct]) => direct.length > MAX_REQUIRES)
  if (crowded !== undefined) {
    throw new DraftProblem(`milestone ${crowded[0]} builds on more than ${MAX_REQUIRES} others`)
  }
  const feasible = new Map(brief.sources.map((s) => [s.id, s.feasible]))
  const byId = new Map(brief.sources.map((s) => [s.id, s]))
  const sourcesFor = (id: string | undefined): MilestoneSource[] | undefined => {
    const source = id === undefined ? undefined : byId.get(id)
    return source?.url === undefined ? undefined : milestoneSource(source)
  }
  const kept = new Map(current?.milestones.map((m) => [m.id, m]) ?? [])
  return {
    suggestedNext: output.suggestedNext,
    milestones: output.milestones.map((m) => {
      const conceptTags = [...new Set(m.concepts.map(tagOf))]
      const steps =
        m.steps === undefined
          ? kept.get(m.id)?.steps
          : composeSteps(
              m.steps,
              conceptTags,
              m.source === undefined || feasible.get(m.source) !== false,
              inRepo,
            )
      return {
        id: m.id,
        outcome: m.outcome.trim(),
        conceptTags,
        sources: sourcesFor(m.source) ?? kept.get(m.id)?.sources ?? [],
        requires: reduced.get(m.id) ?? [],
        ...(steps === undefined ? {} : { steps }),
        ...(threadOf === undefined ? {} : { thread: threadOf.get(m.id)! }),
      }
    }),
  }
}

function anchorBrief(brief: Brief, output: DraftOutput): Brief {
  const sources = new Set(brief.sources.map((s) => s.id))
  const fresh = output.milestones
    .filter((m) => m.source !== undefined && sources.has(m.source))
    .map((m) => ({ tags: m.concepts.map(tagOf), source: m.source! }))
  const drafted = new Set(fresh.flatMap((a) => a.tags))
  const kept = (brief.anchors ?? []).filter((a) => !a.tags.some((tag) => drafted.has(tag)))
  return { ...brief, anchors: [...kept, ...fresh] }
}

function extendBrief(brief: Brief, output: DraftOutput): Brief {
  const added = output.newConcepts ?? []
  if (added.length === 0) return brief
  const concepts = new Map(brief.concepts.map((c) => [c.tag, c]))
  for (const c of added) {
    const tag = tagOf(c.tag)
    if (!concepts.has(tag)) {
      concepts.set(tag, { tag, ...(c.summary === undefined ? {} : { summary: c.summary }) })
    }
  }
  const edges = added.flatMap((c) =>
    c.requires
      .map(tagOf)
      .filter((requires) => concepts.has(requires) && requires !== tagOf(c.tag))
      .map((requires) => ({ concept: tagOf(c.tag), requires, judgment: true })),
  )
  return { ...brief, concepts: [...concepts.values()], edges: [...brief.edges, ...edges] }
}

export {
  DraftOutput,
  DraftProblem,
  StepsOutput,
  anchorBrief,
  composeGraph,
  composeSteps,
  extendBrief,
  milestoneSource,
}
