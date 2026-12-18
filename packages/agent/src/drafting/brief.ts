import type { PathGraph } from '@moko/agent-contract'
import { type } from 'arktype'

const BriefSource = type({
  id: 'string > 0',
  title: 'string > 0',
  kind: 'string',
  'date?': 'string',
  feasible: 'boolean',
})

const BriefConcept = type({ tag: 'string > 0', 'summary?': 'string' })

const BriefEdge = type({
  concept: 'string > 0',
  requires: 'string > 0',
  'source?': 'string',
  'judgment?': 'boolean',
})

const BriefOutput = type({
  sources: BriefSource.array(),
  versions: type({ name: 'string > 0', version: 'string > 0' }).array(),
  concepts: BriefConcept.array().atLeastLength(1),
  edges: BriefEdge.array(),
})

const BriefAnchors = type({ tags: 'string[]', source: 'string' }).array()

type BriefSource = typeof BriefSource.infer
type BriefEdge = typeof BriefEdge.infer
interface BriefAnchor {
  tags: string[]
  source: string
}

type Brief = typeof BriefOutput.infer & { goal: string; anchors?: BriefAnchor[] }

function anchorFor(brief: Brief, tags: readonly string[]): BriefSource | undefined {
  const anchor = brief.anchors?.find((a) => a.tags.some((tag) => tags.includes(tag)))
  return anchor === undefined ? undefined : brief.sources.find((s) => s.id === anchor.source)
}

const tagOf = (value: string): string => value.trim().toLowerCase()

function normalizeBrief(goal: string, output: typeof BriefOutput.infer): Brief {
  const concepts = [
    ...new Map(output.concepts.map((c) => [tagOf(c.tag), { ...c, tag: tagOf(c.tag) }])).values(),
  ]
  const tags = new Set(concepts.map((c) => c.tag))
  const sources = new Set(output.sources.map((s) => s.id))
  const edges = output.edges
    .map((edge) => ({ ...edge, concept: tagOf(edge.concept), requires: tagOf(edge.requires) }))
    .filter((edge) => tags.has(edge.concept) && tags.has(edge.requires))
    .filter((edge) => edge.concept !== edge.requires)
    .map(({ source, judgment: _judgment, ...edge }) =>
      source !== undefined && sources.has(source)
        ? { ...edge, source }
        : { ...edge, judgment: true },
    )
  return { goal, sources: output.sources, versions: output.versions, concepts, edges }
}

function briefFromGraph(goal: string, graph: PathGraph): Brief {
  const byId = new Map(graph.milestones.map((m) => [m.id, m]))
  return {
    goal,
    sources: [],
    versions: [],
    concepts: [...new Set(graph.milestones.flatMap((m) => m.conceptTags))].map((tag) => ({ tag })),
    edges: graph.milestones.flatMap((m) =>
      m.requires.flatMap((id) =>
        m.conceptTags.flatMap((concept) =>
          (byId.get(id)?.conceptTags ?? []).map((requires) => ({
            concept,
            requires,
            judgment: true,
          })),
        ),
      ),
    ),
  }
}

function readBrief(stored: unknown): Brief | undefined {
  if (stored === null || typeof stored !== 'object' || !('goal' in stored)) return undefined
  const output = BriefOutput(stored)
  if (output instanceof type.errors || typeof stored.goal !== 'string') return undefined
  const anchors = BriefAnchors('anchors' in stored ? stored.anchors : [])
  return {
    ...output,
    goal: stored.goal,
    ...(anchors instanceof type.errors ? {} : { anchors }),
  }
}

function briefText(brief: Brief): string {
  const lines = [`Goal: ${brief.goal}`, 'Sources:']
  for (const s of brief.sources) {
    lines.push(
      `- ${s.id}: ${s.title} (${s.kind}${s.date === undefined ? '' : `, ${s.date}`})${s.feasible ? '' : ' [fails the feasibility test: Read and Design steps only]'}`,
    )
  }
  if (brief.sources.length === 0) lines.push('- (none)')
  lines.push('Current versions:')
  lines.push(...brief.versions.map((v) => `- ${v.name} ${v.version}`))
  if (brief.versions.length === 0) lines.push('- (none)')
  lines.push('Concepts:')
  lines.push(
    ...brief.concepts.map((c) => `- ${c.tag}${c.summary === undefined ? '' : `: ${c.summary}`}`),
  )
  lines.push('Concept prerequisites:')
  lines.push(
    ...brief.edges.map(
      (e) =>
        `- ${e.concept} requires ${e.requires} (${e.source === undefined ? 'judgment' : `source ${e.source}`})`,
    ),
  )
  if (brief.edges.length === 0) lines.push('- (none)')
  return lines.join('\n')
}

export { BriefOutput, anchorFor, briefFromGraph, briefText, normalizeBrief, readBrief, tagOf }
export type { Brief, BriefAnchor, BriefEdge, BriefSource }
