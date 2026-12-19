import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import type { ChatPathProposedPayload, Project } from '@moko/agent-contract'
import type { LearningStore, PathDraft } from '@moko/learning'

import type { PathDrafter } from '../../drafting/drafter.js'

const PROPOSE_PATH_UPDATE = 'propose_path_update'
const CHECK_SOURCES = 'check_sources'
const MAX_STEPS = 5
const MAX_STEP = 160
const MAX_REASON = 240

interface PathState {
  draft: PathDraft | undefined
  proposal?: ChatPathProposedPayload['proposal']
  picked?: { milestoneId: string; previous: string }
}

type Drafting = {
  drafter: PathDrafter
  prepared: Parameters<PathDrafter['requestChange']>[2]
}

const MAX_CHANGE = 400
const MAX_IDS = 12

function result(text: string, isError = false): AgentToolResult {
  return {
    content: [{ type: 'text', text }],
    details: {},
    ...(isError ? { isError: true } : {}),
  }
}

function clean(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim().replace(/\s+/gu, ' ')
  return trimmed === '' ? undefined : trimmed.slice(0, max)
}

function field(params: unknown, key: string): unknown {
  if (params === null || typeof params !== 'object' || !(key in params)) return undefined
  const record: Record<string, unknown> = { ...params }
  return record[key]
}

function steps(params: unknown): string[] | undefined {
  const value = field(params, 'path')
  if (!Array.isArray(value)) return undefined
  const cleaned = value.map((step) => clean(step, MAX_STEP))
  if (cleaned.some((step) => step === undefined)) return undefined
  const list = cleaned.filter((step): step is string => step !== undefined)
  return list.length >= 1 && list.length <= MAX_STEPS ? list : undefined
}

function pathTool(state: PathState): AgentTool {
  return {
    name: PROPOSE_PATH_UPDATE,
    label: "Suggest a change to this Project's path",
    description:
      'Suggest a new Suggested path for this Project. The learner sees it as a card in chat and either uses it or tells you what to change; the current path stays until they use it. Give 1-5 steps, each something the learner will be able to do or show, one nextStep (or null), and a one-sentence reason citing what the learner said or did.',
    parameters: {
      type: 'object',
      additionalProperties: true,
      properties: {
        path: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: MAX_STEPS },
        nextStep: { type: ['string', 'null'] },
        reason: { type: 'string' },
      },
      required: ['path', 'reason'],
    },
    execute: async (_id, params) => {
      if (state.draft !== undefined) return result('A path was already suggested this turn.', true)
      const path = steps(params)
      if (path === undefined) return result('Give 1-5 non-blank path steps.', true)
      const reason = clean(field(params, 'reason'), MAX_REASON)
      if (reason === undefined) return result('Give a one-sentence reason.', true)
      state.draft = { path, nextStep: clean(field(params, 'nextStep'), MAX_STEP) ?? null, reason }
      return result(
        'Suggested. The learner will use it or tell you what to change. Now answer the learner.',
      )
    },
  }
}

function changeTool(
  state: PathState,
  projectId: string,
  chatId: string,
  milestoneIds: readonly string[],
  drafting: Drafting,
): AgentTool {
  return {
    name: PROPOSE_PATH_UPDATE,
    label: "Request a change to this Project's direction",
    description:
      "Request a change to the Project's milestone graph. Say what should change, why (citing what the learner said or did), and which milestone ids it affects. Moko drafts the full revision and shows it to the learner as a card; the current direction stays until they use it.",
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        change: { type: 'string' },
        why: { type: 'string' },
        milestoneIds: {
          type: 'array',
          items: { type: 'string', enum: [...milestoneIds] },
          maxItems: MAX_IDS,
        },
      },
      required: ['change', 'why', 'milestoneIds'],
    },
    execute: async (_id, params) => {
      if (state.proposal !== undefined)
        return result('A change was already drafted this turn.', true)
      const change = clean(field(params, 'change'), MAX_CHANGE)
      const why = clean(field(params, 'why'), MAX_REASON)
      if (change === undefined || why === undefined) {
        return result('Say what should change and why.', true)
      }
      const ids = field(params, 'milestoneIds')
      const affected = Array.isArray(ids)
        ? ids.filter((id): id is string => typeof id === 'string' && milestoneIds.includes(id))
        : []
      const drafted = await drafting.drafter.requestChange(
        projectId,
        { change, why, milestoneIds: affected },
        drafting.prepared,
        chatId,
      )
      if (!drafted.ok) {
        return result(
          `The change could not be drafted (${drafted.error}). Answer the learner.`,
          true,
        )
      }
      state.proposal = drafted.proposal
      return result(
        'Drafted. The learner sees the revision as a card and will use it or ask for changes. Now answer the learner.',
      )
    },
  }
}

function checkSourcesTool(
  state: PathState,
  projectId: string,
  chatId: string,
  drafting: Drafting,
): AgentTool {
  return {
    name: CHECK_SOURCES,
    label: 'Check sources again',
    description:
      "Check the Project's direction against current sources again when the learner asks. Moko re-runs its research and shows any revision as a card.",
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    execute: async () => {
      if (state.proposal !== undefined)
        return result('A change was already drafted this turn.', true)
      const drafted = await drafting.drafter.checkSources(projectId, drafting.prepared, chatId)
      if (!drafted.ok) {
        return result(
          `The sources could not be checked (${drafted.error}). Answer the learner.`,
          true,
        )
      }
      state.proposal = drafted.proposal
      return result(
        'Checked. The learner sees the revision as a card, with the sources Moko checked. Now answer the learner.',
      )
    },
  }
}

function numbered(path: readonly string[]): string {
  return path.map((step, i) => `${i + 1}. ${step}`).join('\n')
}

function pathGuidance(project: Project, planned: boolean, filed: boolean): string {
  const parts = [
    '## Planning this Project',
    `The Suggested path is your short plan toward the goal; the learner sees it on the Project page. It is a suggestion only: never block or gate the learner on it, and honour any request that leaves it.`,
  ]
  if (!planned && filed) {
    parts.push(
      `Moko created this Project when it filed the learner's chat, so the learner never set out to plan it. Do not ask where they stand or interview them about their level, and do not interrupt their question. When the conversation already shows what they are after, call ${PROPOSE_PATH_UPDATE} with a short flat path of 2-4 steps drawn from what they asked and showed here, and cite that in the reason. If it does not yet, keep teaching and suggest one once it does.`,
    )
  } else if (!planned) {
    parts.push(
      `You have not yet suggested a path from what the learner told you. If you have not asked where they stand, do that before teaching, with a short, open conversation: ask them to describe the gap between what they can do now and the goal, and any weak spots they already know about, or to rate themselves in their own words. One or two questions, not quiz questions. Wait for their answer. Once they have answered, or said skip or just start, call ${PROPOSE_PATH_UPDATE} with a path shaped by what they told you.`,
    )
  } else if (project.path.length === 0) {
    parts.push(
      `This Project has no path yet. Once you know where the learner stands, call ${PROPOSE_PATH_UPDATE}.`,
    )
  }
  if (
    project.graph === undefined &&
    project.pathProposal !== undefined &&
    'graph' in project.pathProposal
  ) {
    parts.push(
      `A suggested direction is waiting for the learner as a card (milestone id: outcome):\n${project.pathProposal.graph.milestones.map((m) => `- ${m.id}: ${m.outcome}`).join('\n')}\nIf they ask for a change to it, call ${PROPOSE_PATH_UPDATE} with a change request: what should change, why, and the affected milestone ids. Moko redrafts it as a new card. Still answer the learner in text.`,
    )
    return parts.join('\n\n')
  }
  if (project.pathProposal !== undefined) {
    parts.push(
      `A suggestion is already waiting for the learner:\n${numbered('path' in project.pathProposal ? project.pathProposal.path : project.pathProposal.graph.milestones.map((m) => m.outcome))}\nThe learner was asked to read it over and either use it or tell you what is missing or should change. If they comment on it, call ${PROPOSE_PATH_UPDATE} again with a revised path that takes their comment into account; it replaces the waiting one. Otherwise do not suggest another unless something new has come up.`,
    )
  }
  if (project.graph !== undefined) {
    parts.push(
      `To change the direction, call ${PROPOSE_PATH_UPDATE} with a change request: what should change, why, and the affected milestone ids. Moko drafts the full revision and shows it as a card. Request a change without being asked only when the shape is wrong: a missing prerequisite, a changed goal, or a milestone that does not fit. When the learner asks to check sources again, call ${CHECK_SOURCES}. Still answer the learner's message in text.`,
      'Mention a milestone that is "Moved on, not shown yet" only when it bears on what the learner asks.',
      'When the learner says they already know a milestone that is not Shown, offer one problem on it or remind them they can mark it "I\'ve moved on"; do not request a change for it.',
      'When the Project context says the Suggested next just became Shown, say so once, in one line naming the choices.',
    )
    return parts.join('\n\n')
  }
  parts.push(
    'If the learner asks for a plan, a roadmap or what to learn in what order, mention once in this chat that they can set a direction for this Project: "Set a direction" on the Project page or in its menu walks them through a few questions and suggests milestones. Do not mention it otherwise, and do not repeat it.',
  )
  parts.push(
    `Call ${PROPOSE_PATH_UPDATE} without being asked whenever the plan should change: the learner already knows a step, a sticking point shows a missing prerequisite, or the goal has shifted. Give 1-5 steps, each naming something the learner will be able to do or show (e.g. "Parse two flags with clap and print usage on bad input"), one next step, and a one-sentence reason addressed to the learner that cites what they said or did. The learner sees it as a card in chat and either uses it or tells you what to change, so still answer their message in text, do not restate the path, and invite them to look it over.`,
  )
  return parts.join('\n\n')
}

interface PathPlanning {
  tool: AgentTool
  tools: AgentTool[]
  guidance: string
  apply: () => ChatPathProposedPayload | undefined
}

function preparePathPlanning(
  learning: LearningStore,
  chat: { id: string; projectId?: string },
  drafting?: Drafting,
): PathPlanning | undefined {
  const projectId = chat.projectId
  if (projectId === undefined) return undefined
  const project = learning.readProject(projectId)
  if (project === undefined) return undefined
  const state: PathState = { draft: undefined }
  const setSuggestedNext: AgentTool | undefined =
    project.graph === undefined
      ? undefined
      : {
          name: 'set_suggested_next',
          label: 'Choose the next milestone',
          description:
            'Apply the learner’s choice of which available milestone to work on next. Use the milestone id from the Project context.',
          parameters: {
            type: 'object',
            additionalProperties: false,
            properties: {
              id: { type: 'string', enum: project.graph.milestones.map((item) => item.id) },
            },
            required: ['id'],
          },
          execute: async (_id, params) => {
            const id = clean(field(params, 'id'), 100)
            const current = learning.readProject(projectId)
            if (
              id === undefined ||
              current?.graph === undefined ||
              !current.graph.milestones.some((item) => item.id === id)
            )
              return result('Choose a milestone id from the current Project graph.', true)
            const updated = learning.updateDirection(projectId, {
              ...current.graph,
              suggestedNext: id,
            })
            if (updated === undefined)
              return result('The Project direction is no longer available.', true)
            state.picked = {
              milestoneId: id,
              previous: state.picked?.previous ?? current.graph.suggestedNext,
            }
            drafting?.drafter.detailSuggestedNext(projectId, drafting.prepared, chat.id)
            return result(
              `Suggested next: ${updated.graph?.milestones.find((item) => item.id === id)?.outcome ?? id}.`,
            )
          },
        }
  const waiting = project.pathProposal
  const direction =
    project.graph ?? (waiting !== undefined && 'graph' in waiting ? waiting.graph : undefined)
  const proposeTool =
    direction !== undefined && drafting !== undefined
      ? changeTool(
          state,
          projectId,
          chat.id,
          direction.milestones.map((m) => m.id),
          drafting,
        )
      : pathTool(state)
  const recheck =
    project.graph !== undefined && drafting !== undefined
      ? checkSourcesTool(state, projectId, chat.id, drafting)
      : undefined
  return {
    tool: proposeTool,
    tools: [
      proposeTool,
      ...(setSuggestedNext === undefined ? [] : [setSuggestedNext]),
      ...(recheck === undefined ? [] : [recheck]),
    ],
    guidance: pathGuidance(
      project,
      learning.hasPathProposals(projectId),
      learning.createdByFiling(projectId),
    ),
    apply: () => {
      if (state.picked !== undefined) learning.recordPathPick(chat.id, projectId, state.picked)
      if (state.proposal !== undefined) return { projectId, proposal: state.proposal }
      if (state.draft === undefined || learning.readProject(projectId) === undefined) {
        return undefined
      }
      return { projectId, proposal: learning.proposePath(projectId, state.draft, chat.id) }
    },
  }
}

export { PROPOSE_PATH_UPDATE, preparePathPlanning }
export type { PathPlanning }
