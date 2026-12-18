import type { Api, Credential, Model } from '@earendil-works/pi-ai'
import type { ChatPathProposedPayload, DirectionPlanStage } from '@moko/agent-contract'
import type { LearningStore, StoredPlan } from '@moko/learning'
import { type } from 'arktype'

import type { AgentSession } from '../session.js'
import { modelsForCredential } from '../session/turn.js'
import type { Drafted, PathDrafter } from './drafter.js'

interface Prepared {
  model: Model<Api>
  credential: Credential
}

const MAX_PLAN_TURNS = 10
const GIST_INPUT_CHARS = 8000
const GIST_OUTPUT_CHARS = 600
const GIST_MAX_TOKENS = 200
const ANSWERS_INPUT_CHARS = 4000
const MAX_REMEMBER = 4
const MAX_REMEMBER_CHARS = 120
const MAX_GOAL_CHARS = 200

const PLAN_ACTION_TEXT = "Let's set a direction for this Project."

const GIST_SYSTEM_PROMPT = [
  "You read only the learner's own messages from earlier chats in one Project, newest first.",
  'In at most three short sentences, say what they have told you about their aim, what they have already done, and their constraints (time, deadlines, required tools).',
  'Use only what the messages say. Leave out anything about the tutor, and say nothing when the messages tell you none of this.',
].join('\n')

const INTAKE_SYSTEM_PROMPT = [
  "You turn a learner's answers from a planning chat into notes for drafting their Project's direction.",
  'Call record_intake exactly once. Do not use any other tool.',
  "summary: what the learner told you about their aim, prior work and constraints, in their terms. When earlier-chat notes are given, include a fact from them only when the learner's answers confirm it; leave out anything they corrected or did not address. Moko treats the summary as confirmed by the learner.",
  "goal: only when the learner's answers make their goal clearer than the Project goal, a one-line refined goal in their words. Otherwise leave it out.",
  'remember: up to four short facts about the learner worth keeping across Projects (background, time, aims), each a plain sentence they would agree with. Skip anything they said "skip" to.',
].join('\n')

const INTAKE_TOOL = {
  name: 'record_intake',
  description:
    "Record the learner's planning answers: a summary, an optional refined goal, and facts worth remembering.",
  parameters: {
    type: 'object',
    properties: {
      summary: { type: 'string' },
      goal: { type: 'string' },
      remember: { type: 'array', items: { type: 'string' }, maxItems: MAX_REMEMBER },
    },
    required: ['summary', 'remember'],
  },
}

const IntakeOutput = type({ summary: 'string', 'goal?': 'string', remember: 'string[]' })

function questionsGuidance(gist: string | undefined): string {
  return [
    'This chat is setting a direction for the Project. Moko runs it in stages; this turn is the open questions.',
    ...(gist === undefined
      ? [
          'Ask two or three short open questions in one message: what this is for, what the learner has already done toward it, and anything fixed (a deadline, time per week, a stack they must use).',
        ]
      : [
          `From the learner's earlier chats in this Project: ${gist}`,
          'Say back what you gathered in a sentence or two and ask whether it is still right. Then ask only what it does not cover among: what this is for, what they have already done, and anything fixed (a deadline, time per week, a stack they must use). Do not re-ask what it already answers.',
        ]),
    'Tell them they can answer "skip" to any of them. Do not pose problems, checks or quizzes, and do not suggest milestones yet.',
  ].join('\n')
}

const DRAFT_GUIDANCE = [
  'This chat is setting a direction for the Project. The learner has answered the open questions, and Moko drafts a suggested direction from what they said as soon as you reply.',
  'In two or three sentences, say back what you will plan around. Do not list milestones or steps: the learner sees the suggestion as a card below your reply.',
  'Do not pose problems, checks or quizzes.',
].join('\n')

interface PlanTurn {
  stage: DirectionPlanStage
  guidance: string
  finish: () => Promise<ChatPathProposedPayload | undefined>
}

interface DirectionPlanner {
  turn: (chatId: string, prepared: Prepared) => Promise<PlanTurn | undefined>
  justPlan: (projectId: string, chatId: string) => Promise<Drafted>
}

function stageFor(plan: StoredPlan): 'questions' | 'draft' {
  return plan.stage === 'questions' ? 'questions' : 'draft'
}

function createDirectionPlanner(
  session: AgentSession,
  learning: LearningStore,
  drafter: PathDrafter,
): DirectionPlanner {
  const prepare = async (): Promise<Prepared | undefined> => {
    const preparation = await session.prepareTurn()
    return preparation.status === 'ready' ? preparation : undefined
  }

  const complete = (
    prepared: Prepared,
    systemPrompt: string,
    prompt: string,
    tool?: typeof INTAKE_TOOL,
  ) =>
    modelsForCredential(
      session.models,
      prepared.model.provider,
      prepared.credential,
    ).completeSimple(
      prepared.model,
      {
        systemPrompt,
        messages: [{ role: 'user', content: prompt, timestamp: Date.now() }],
        ...(tool === undefined ? {} : { tools: [tool] }),
      },
      { transport: 'sse', ...(tool === undefined ? { maxTokens: GIST_MAX_TOKENS } : {}) },
    )

  const gistFor = async (projectId: string, prepared: Prepared): Promise<string | undefined> => {
    const messages = learning.plans.earlierLearnerMessages(projectId, GIST_INPUT_CHARS)
    if (messages.length === 0) return undefined
    try {
      const reply = await complete(
        prepared,
        GIST_SYSTEM_PROMPT,
        messages.map((text) => `- ${text}`).join('\n'),
      )
      if (reply.stopReason === 'error' || reply.stopReason === 'aborted') return undefined
      const text = reply.content
        .flatMap((block) => (block.type === 'text' ? [block.text] : []))
        .join('')
        .trim()
      return text === '' ? undefined : text.slice(0, GIST_OUTPUT_CHARS)
    } catch {
      return undefined
    }
  }

  const answersIn = (chatId: string): string[] =>
    (learning.readChat(chatId)?.messages ?? [])
      .filter((message) => message.role === 'user' && message.text.trim() !== PLAN_ACTION_TEXT)
      .map((message) => message.text.trim())
      .filter((text) => text !== '')

  const intake = async (
    goal: string,
    plan: StoredPlan,
    answers: string[],
    prepared: Prepared,
  ): Promise<{ summary: string; goal?: string; remember: string[] }> => {
    const joined = answers.join('\n').slice(0, ANSWERS_INPUT_CHARS)
    const fallback = { summary: joined, remember: [] }
    try {
      const reply = await complete(
        prepared,
        INTAKE_SYSTEM_PROMPT,
        [
          `Project goal: ${goal}`,
          ...(plan.gist === undefined
            ? []
            : [`Earlier-chat notes shown to the learner: ${plan.gist}`]),
          "The learner's answers:",
          joined,
        ].join('\n'),
        INTAKE_TOOL,
      )
      const call = reply.content.find((b) => b.type === 'toolCall' && b.name === INTAKE_TOOL.name)
      if (call?.type !== 'toolCall') return fallback
      const output = IntakeOutput(call.arguments)
      if (output instanceof type.errors) return fallback
      const refined = output.goal?.trim().slice(0, MAX_GOAL_CHARS)
      return {
        summary: output.summary.trim() || joined,
        ...(refined === undefined || refined === '' || refined === goal.trim()
          ? {}
          : { goal: refined }),
        remember: [
          ...new Set(output.remember.map((text) => text.trim()).filter((text) => text !== '')),
        ]
          .filter((text) => text.length <= MAX_REMEMBER_CHARS)
          .slice(0, MAX_REMEMBER),
      }
    } catch {
      return fallback
    }
  }

  const draft = async (
    plan: StoredPlan,
    lessEvidence: boolean,
    prepared?: Prepared,
  ): Promise<Drafted> => {
    const project = learning.readProject(plan.projectId)
    if (project === undefined) return { ok: false, error: `unknown project: ${plan.projectId}` }
    const answers = answersIn(plan.chatId)
    let gist: string | undefined
    if (answers.length > 0) {
      const ready = prepared ?? (await prepare())
      if (ready !== undefined) {
        const notes = await intake(project.goal, plan, answers, ready)
        gist = notes.summary
        learning.plans.update(plan.chatId, {
          remember: notes.remember,
          ...(notes.goal === undefined ? {} : { refinedGoal: notes.goal }),
        })
      }
    }
    const drafted = await drafter.draftDirection(plan.projectId, {
      ...(gist === undefined ? {} : { gist }),
      sourceChatId: plan.chatId,
    })
    learning.plans.update(
      plan.chatId,
      drafted.ok
        ? { stage: 'proposed', proposalId: drafted.proposal.id, lessEvidence, error: null }
        : { stage: plan.stage === 'ended' ? 'ended' : 'draft', error: drafted.error },
    )
    return drafted
  }

  return {
    turn: async (chatId, prepared) => {
      const plan = learning.plans.forChat(chatId)
      if (plan === undefined || plan.stage === 'proposed' || plan.stage === 'ended')
        return undefined
      if (plan.turns >= MAX_PLAN_TURNS) {
        learning.plans.update(chatId, { stage: 'ended' })
        return undefined
      }
      if (stageFor(plan) === 'questions') {
        const gist = await gistFor(plan.projectId, prepared)
        if (gist !== undefined) learning.plans.update(chatId, { gist })
        return {
          stage: 'questions',
          guidance: questionsGuidance(gist),
          finish: async () => {
            learning.plans.update(chatId, { stage: 'answers', turns: plan.turns + 1 })
            return undefined
          },
        }
      }
      return {
        stage: 'draft',
        guidance: DRAFT_GUIDANCE,
        finish: async () => {
          const counted = learning.plans.update(chatId, { stage: 'draft', turns: plan.turns + 1 })
          if (counted === undefined) return undefined
          const drafted = await draft(counted, false, prepared)
          return drafted.ok ? { projectId: plan.projectId, proposal: drafted.proposal } : undefined
        },
      }
    },

    justPlan: async (projectId, chatId) => {
      const plan = learning.plans.forChat(chatId)
      if (plan === undefined || plan.projectId !== projectId) {
        return { ok: false, error: 'this chat is not setting a direction for the Project' }
      }
      if (plan.stage === 'proposed') {
        return { ok: false, error: 'this chat already suggested a direction' }
      }
      return draft(plan, plan.stage !== 'draft' && plan.stage !== 'ended')
    },
  }
}

export { createDirectionPlanner, MAX_PLAN_TURNS, PLAN_ACTION_TEXT }
export type { DirectionPlanner, PlanTurn }
