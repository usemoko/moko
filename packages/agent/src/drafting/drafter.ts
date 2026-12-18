import type { Api, Credential, Model } from '@earendil-works/pi-ai'
import type { GraphPathProposal, PathGraph } from '@moko/agent-contract'
import { InvalidPathGraph } from '@moko/learning'
import type { BriefGrounding, GraphDraft, LearningStore } from '@moko/learning'
import { type } from 'arktype'

import type { AgentSession } from '../session.js'
import { modelsForCredential } from '../session/turn.js'
import {
  BriefOutput,
  anchorFor,
  briefFromGraph,
  briefText,
  normalizeBrief,
  readBrief,
} from './brief.js'
import type { Brief } from './brief.js'
import {
  DraftOutput,
  DraftProblem,
  StepsOutput,
  anchorBrief,
  composeGraph,
  composeSteps,
  extendBrief,
} from './compose.js'

interface Prepared {
  model: Model<Api>
  credential: Credential
}

type Drafted = { ok: true; proposal: GraphPathProposal } | { ok: false; error: string }

interface ChangeRequest {
  change: string
  why: string
  milestoneIds: string[]
}

interface PathDrafter {
  draftDirection: (
    projectId: string,
    input: { gist?: string; sourceChatId?: string },
  ) => Promise<Drafted>
  requestChange: (
    projectId: string,
    request: ChangeRequest,
    prepared?: Prepared,
    sourceChatId?: string,
  ) => Promise<Drafted>
  detailSuggestedNext: (projectId: string, prepared?: Prepared, sourceChatId?: string) => void
}

const STEP_KINDS = [
  'Step kinds:',
  '- practice: a Practice problem on one of the milestone concepts.',
  '- read: a chat launch point on reading something, ending in one recall question.',
  '- build: one of 2-5 staged Practice problems with tests, each one sitting, single process, no I/O. Give all stages of a build in order.',
  '- design: pseudocode or a design discussion.',
  'A milestone whose source fails the feasibility test gets read and design steps only.',
].join('\n')

const BRIEF_SYSTEM_PROMPT = [
  "You prepare a short research brief for an adult learner's goal. No search is available: rely on what you know.",
  'Call submit_brief exactly once. Do not use any other tool.',
  'sources: what a learner would read (docs, papers, engineering posts), each with an id, kind and date when known, and feasible = whether it passes all four questions: it names one mechanism; a test can drive that mechanism in one process with no I/O; its prerequisites are covered; each stage fits one sitting.',
  'versions: current versions of the tools the goal involves.',
  'concepts: 4-30 short lowercase Concept tags the goal needs.',
  'edges: concept requires concept. Each edge cites a source id, or sets judgment true when it is your own judgment.',
].join('\n')

const DRAFT_SYSTEM_PROMPT = [
  "You group a research brief's concepts into Milestones for an adult learner's Project.",
  'Call draft_graph exactly once. Do not use any other tool.',
  'Give 3-12 milestones. Each has an id, an outcome naming something the learner will be able to do or show, 1-3 of the brief concept tags (a concept goes in at most one milestone), and optionally the brief source id it rests on.',
  "Do not give prerequisites: Moko derives them from the brief's concept edges.",
  'Pick suggestedNext from the milestones whose concepts require nothing outside themselves, and write 2-6 steps for it only.',
  STEP_KINDS,
  'reason: one sentence addressed to the learner.',
].join('\n')

const CHANGE_SYSTEM_PROMPT = [
  DRAFT_SYSTEM_PROMPT,
  'You are revising the current direction to carry out a change request. Write the full graph after the change.',
  'Reuse the id of every milestone you keep; a new id means a new milestone. Kept milestones keep their steps unless you rewrite them.',
  'When the change needs concepts the brief lacks, add them in newConcepts with the concepts each requires.',
].join('\n')

const DETAIL_SYSTEM_PROMPT = [
  "You write the steps for one Milestone of an adult learner's Project.",
  'Call detail_milestone exactly once with 2-6 steps. Do not use any other tool.',
  STEP_KINDS,
  "Each step's conceptTags are a subset of the milestone's.",
].join('\n')

const stepSchema = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['practice', 'read', 'build', 'design'] },
    text: { type: 'string' },
    conceptTags: { type: 'array', items: { type: 'string' } },
  },
  required: ['kind', 'text'],
  additionalProperties: false,
} as const

const BRIEF_TOOL = {
  name: 'submit_brief',
  description: 'Submit the research brief: sources, current versions, concepts and their edges.',
  parameters: {
    type: 'object',
    properties: {
      sources: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            title: { type: 'string' },
            kind: { type: 'string' },
            date: { type: 'string' },
            feasible: { type: 'boolean' },
          },
          required: ['id', 'title', 'kind', 'feasible'],
        },
      },
      versions: {
        type: 'array',
        items: {
          type: 'object',
          properties: { name: { type: 'string' }, version: { type: 'string' } },
          required: ['name', 'version'],
        },
      },
      concepts: {
        type: 'array',
        items: {
          type: 'object',
          properties: { tag: { type: 'string' }, summary: { type: 'string' } },
          required: ['tag'],
        },
      },
      edges: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            concept: { type: 'string' },
            requires: { type: 'string' },
            source: { type: 'string' },
            judgment: { type: 'boolean' },
          },
          required: ['concept', 'requires'],
        },
      },
    },
    required: ['sources', 'versions', 'concepts', 'edges'],
  },
}

const DRAFT_TOOL = {
  name: 'draft_graph',
  description: 'Submit the milestones grouping the brief concepts, the suggestedNext and a reason.',
  parameters: {
    type: 'object',
    properties: {
      milestones: {
        type: 'array',
        minItems: 3,
        maxItems: 12,
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            outcome: { type: 'string' },
            concepts: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 3 },
            source: { type: 'string' },
            steps: { type: 'array', items: stepSchema, minItems: 2, maxItems: 6 },
          },
          required: ['id', 'outcome', 'concepts'],
        },
      },
      suggestedNext: { type: 'string' },
      reason: { type: 'string' },
      newConcepts: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            tag: { type: 'string' },
            summary: { type: 'string' },
            requires: { type: 'array', items: { type: 'string' } },
          },
          required: ['tag', 'requires'],
        },
      },
    },
    required: ['milestones', 'suggestedNext', 'reason'],
  },
}

const DETAIL_TOOL = {
  name: 'detail_milestone',
  description: 'Submit the 2-6 steps for the milestone.',
  parameters: {
    type: 'object',
    properties: { steps: { type: 'array', items: stepSchema, minItems: 2, maxItems: 6 } },
    required: ['steps'],
  },
}

type Tool = typeof BRIEF_TOOL | typeof DRAFT_TOOL | typeof DETAIL_TOOL

function graphText(graph: PathGraph, statuses: Map<string, string>): string {
  return graph.milestones
    .map(
      (m) =>
        `- ${m.id}: ${m.outcome} [${m.conceptTags.join(', ')}] requires ${m.requires.join(', ') || 'nothing'}; ${statuses.get(m.id) ?? 'status unknown'}${m.steps === undefined ? '' : `; ${m.steps.length} steps`}${m.id === graph.suggestedNext ? ' (Suggested next)' : ''}`,
    )
    .join('\n')
}

function createPathDrafter(session: AgentSession, learning: LearningStore): PathDrafter {
  const prepare = async (prepared?: Prepared): Promise<Prepared | string> => {
    if (prepared !== undefined) return prepared
    const preparation = await session.prepareTurn()
    if (preparation.status === 'ready') return preparation
    if (preparation.status === 'no-account') return 'sign in before drafting a direction'
    if (preparation.status === 'no-selection') return 'select a model before drafting a direction'
    return 'model catalog temporarily unavailable'
  }

  const call = async (
    prepared: Prepared,
    systemPrompt: string,
    prompt: string,
    tool: Tool,
  ): Promise<unknown> => {
    const reply = await modelsForCredential(
      session.models,
      prepared.model.provider,
      prepared.credential,
    ).completeSimple(
      prepared.model,
      {
        systemPrompt,
        messages: [{ role: 'user', content: prompt, timestamp: Date.now() }],
        tools: [tool],
      },
      { transport: 'sse' },
    )
    if (reply.stopReason === 'error' || reply.stopReason === 'aborted') {
      throw new DraftProblem(reply.errorMessage?.trim() || 'provider request failed')
    }
    const toolCall = reply.content.find((b) => b.type === 'toolCall' && b.name === tool.name)
    if (toolCall?.type !== 'toolCall' || toolCall.argumentsError !== undefined) {
      throw new DraftProblem(`model did not call ${tool.name}`)
    }
    return toolCall.arguments
  }

  const parse = <T>(
    schema: (value: unknown) => T | type.errors,
    value: unknown,
    what: string,
  ): T => {
    const result = schema(value)
    if (result instanceof type.errors)
      throw new DraftProblem(`malformed ${what}: ${result.summary}`)
    return result
  }

  const propose = (
    projectId: string,
    brief: Brief,
    grounding: BriefGrounding,
    graph: GraphDraft,
    reason: string,
    sourceChatId?: string,
  ): GraphPathProposal => {
    const briefId = learning.recordPathBrief(projectId, grounding, brief)
    const proposal = learning.proposePath(projectId, { graph, reason, briefId }, sourceChatId)
    if (!('graph' in proposal)) throw new DraftProblem('expected a graph revision')
    return proposal
  }

  const run = async (work: () => Promise<GraphPathProposal>): Promise<Drafted> => {
    try {
      return { ok: true, proposal: await work() }
    } catch (error) {
      if (error instanceof DraftProblem || error instanceof InvalidPathGraph) {
        return { ok: false, error: error.message }
      }
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  const statuses = (projectId: string): Map<string, string> =>
    new Map(
      learning.readProject(projectId)?.progress?.milestones.map((m) => [m.id, m.status]) ?? [],
    )

  const inflight = new Set<string>()

  return {
    draftDirection: async (projectId, input) => {
      const project = learning.readProject(projectId)
      if (project === undefined) return { ok: false, error: `unknown project: ${projectId}` }
      const ready = await prepare()
      if (typeof ready === 'string') return { ok: false, error: ready }
      return run(async () => {
        const stated = learning.profile
          .promptEntries()
          .filter((entry) => entry.kind === 'stated')
          .map((entry) => `- ${entry.text}`)
        const prompt = [
          `Goal: ${project.goal}`,
          ...(stated.length === 0 ? [] : ['What the learner has told Moko:', ...stated]),
          ...(input.gist === undefined || input.gist.trim() === ''
            ? []
            : ['What the learner said while planning:', input.gist.trim()]),
        ].join('\n')
        const brief = normalizeBrief(
          project.goal,
          parse(BriefOutput, await call(ready, BRIEF_SYSTEM_PROMPT, prompt, BRIEF_TOOL), 'brief'),
        )
        const output = parse(
          DraftOutput,
          await call(ready, DRAFT_SYSTEM_PROMPT, briefText(brief), DRAFT_TOOL),
          'draft',
        )
        const graph = composeGraph(brief, { ...output, newConcepts: [] }, project.graph)
        const next = graph.milestones.find((m) => m.id === graph.suggestedNext)
        if (next !== undefined && next.steps === undefined) {
          throw new DraftProblem('write 2-6 steps for the Suggested next')
        }
        return propose(
          projectId,
          anchorBrief(brief, output),
          'none',
          graph,
          output.reason,
          input.sourceChatId,
        )
      })
    },

    requestChange: async (projectId, request, prepared, sourceChatId) => {
      const project = learning.readProject(projectId)
      const waiting = project?.pathProposal
      const graph =
        project?.graph ?? (waiting !== undefined && 'graph' in waiting ? waiting.graph : undefined)
      if (project === undefined || graph === undefined) {
        return { ok: false, error: 'this Project has no direction to change' }
      }
      const ready = await prepare(prepared)
      if (typeof ready === 'string') return { ok: false, error: ready }
      return run(async () => {
        const brief =
          readBrief(learning.pathBrief(projectId)?.brief) ?? briefFromGraph(project.goal, graph)
        const prompt = [
          briefText(brief),
          'Current direction (id: outcome [concepts]):',
          graphText(graph, statuses(projectId)),
          `Change: ${request.change}`,
          `Why: ${request.why}`,
          `Affected milestones: ${request.milestoneIds.join(', ') || '(none named)'}`,
        ].join('\n')
        const output = parse(
          DraftOutput,
          await call(ready, CHANGE_SYSTEM_PROMPT, prompt, DRAFT_TOOL),
          'draft',
        )
        const extended = extendBrief(brief, output)
        const drafted = composeGraph(extended, output, graph)
        return propose(
          projectId,
          anchorBrief(extended, output),
          'none',
          drafted,
          output.reason,
          sourceChatId,
        )
      })
    },

    detailSuggestedNext: (projectId, prepared, sourceChatId) => {
      const graph = learning.readProject(projectId)?.graph
      const target = graph?.milestones.find((m) => m.id === graph.suggestedNext)
      if (graph === undefined || target === undefined || target.steps !== undefined) return
      const key = `${projectId}:${target.id}`
      if (inflight.has(key)) return
      inflight.add(key)
      learning.setDetailing(projectId, target.id)
      learning.setDetailingError(projectId, undefined)
      const work = async (): Promise<void> => {
        const ready = await prepare(prepared)
        if (typeof ready === 'string') throw new DraftProblem(ready)
        const stored = learning.pathBrief(projectId)
        const brief = readBrief(stored?.brief)
        const source = brief === undefined ? undefined : anchorFor(brief, target.conceptTags)
        const byId = new Map(graph.milestones.map((m) => [m.id, m]))
        const prompt = [
          `Goal: ${learning.readProject(projectId)?.goal ?? ''}`,
          `Milestone: ${target.outcome}`,
          `Concept tags: ${target.conceptTags.join(', ')}`,
          `Builds on: ${target.requires.map((id) => byId.get(id)?.outcome ?? id).join('; ') || 'nothing'}`,
          ...(brief === undefined
            ? []
            : ['Current versions:', ...brief.versions.map((v) => `- ${v.name} ${v.version}`)]),
          ...(source === undefined || source.feasible
            ? []
            : [
                `Its source ${source.title} fails the feasibility test: read and design steps only.`,
              ]),
        ].join('\n')
        const output = parse(
          StepsOutput,
          await call(ready, DETAIL_SYSTEM_PROMPT, prompt, DETAIL_TOOL),
          'steps',
        )
        const steps = composeSteps(output.steps, target.conceptTags, source?.feasible !== false)
        const current = learning.readProject(projectId)?.graph
        const still = current?.milestones.find((m) => m.id === target.id)
        if (current === undefined || still === undefined || still.steps !== undefined) return
        learning.proposePath(
          projectId,
          {
            graph: {
              ...current,
              milestones: current.milestones.map((m) => (m.id === target.id ? { ...m, steps } : m)),
            },
            reason: `Steps for ${target.outcome}.`,
            ...(stored === undefined ? {} : { briefId: stored.id }),
          },
          sourceChatId,
        )
      }
      void work()
        .catch((error: unknown) => {
          learning.setDetailingError(projectId, {
            milestoneId: target.id,
            message: error instanceof Error ? error.message : String(error),
          })
        })
        .finally(() => {
          inflight.delete(key)
          learning.setDetailing(projectId, undefined)
        })
    },
  }
}

export { createPathDrafter }
export type { ChangeRequest, Drafted, PathDrafter }
