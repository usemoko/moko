import type { Api, Credential, Model } from '@earendil-works/pi-ai'
import type { ChatPathProposedPayload, DirectionPlanStage } from '@moko/agent-contract'
import { PLAN_TURN_CAP } from '@moko/learning'
import type { Diagnostic, LearningStore, ReuseAttempt, StoredPlan } from '@moko/learning'
import { isSetupComplete } from '@moko/learning/execution-setup'
import { isDemonstrated } from '@moko/learning/scope-state'
import { type } from 'arktype'

import type { AgentSession } from '../session.js'
import { modelsForCredential } from '../session/turn.js'
import type { Drafted, PathDrafter } from './drafter.js'

interface Prepared {
  model: Model<Api>
  credential: Credential
}

const MAX_PLAN_TURNS = PLAN_TURN_CAP
const GIST_INPUT_CHARS = 8000
const GIST_OUTPUT_CHARS = 600
const GIST_MAX_TOKENS = 200
const ANSWERS_INPUT_CHARS = 4000
const MAX_REMEMBER = 4
const MAX_REMEMBER_CHARS = 120
const MAX_GOAL_CHARS = 200

const PLAN_ACTION_TEXT = "Let's set a direction for this Project."
const DRAFT_ACTION_TEXT = 'Draft the direction from what I tried.'
const PRACTICE_ACTION_TEXT = 'Please give me a fresh practice problem.'
const FEEDBACK_ACTION_TEXT = 'Please give feedback on my submitted attempt.'
const PREDICTION_ACTION_TEXT = 'Please give me some code to predict.'
const SYNTHETIC_TEXTS = new Set([
  PLAN_ACTION_TEXT,
  DRAFT_ACTION_TEXT,
  PRACTICE_ACTION_TEXT,
  FEEDBACK_ACTION_TEXT,
  PREDICTION_ACTION_TEXT,
])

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

function questionsGuidance(gist: string | undefined, current: string[]): string {
  return [
    'This chat is setting a direction for the Project. Moko runs it in stages; this turn is the open questions.',
    ...current,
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

function answersGuidance(evidence: Evidence, probes: boolean): string {
  return [
    'This chat is setting a direction for the Project. The learner has answered the open questions. Next, Moko poses 2-4 short problems, one at a time, to find where they are.',
    'In two or three sentences, say back what you will plan around, and say a few short problems come next. They can press "Just plan it" to skip them.',
    ...(evidence.demonstrated.length === 0
      ? []
      : [
          `They have already Demonstrated these in this Project, so the problems skip them. Say so in one sentence: ${evidence.demonstrated.join(', ')}.`,
        ]),
    ...(evidence.done.length === 0
      ? []
      : [
          `These milestones of the current direction are Shown or Moved on, so the problems skip them too: ${evidence.done.join('; ')}.`,
        ]),
    ...(probes
      ? []
      : [
          'Code running is not set up on this computer. If the goal is about code, say once, in one sentence, that they can set it up under Settings, Code execution, so problems can run; until then problems are answered in prose.',
        ]),
    'Do not pose problems, checks or quizzes yourself: Moko poses the first one below your reply.',
  ].join('\n')
}

function itemGuidance(
  kind: 'practice' | 'prediction-check',
  diagnostic: Diagnostic,
  evidence: Evidence,
  probes: boolean,
): string {
  const last = diagnostic.items.at(-1)
  const position = diagnostic.items.length + 1
  return [
    `This turn poses item ${position} of a short diagnostic (2-4 items) in a chat setting a direction for the Project. It finds the edge of what the learner can do toward their goal; it does not teach.`,
    ...(last === undefined
      ? [
          'This is the first item: pitch it at what the learner said they have already done toward the goal.',
        ]
      : [
          diagnostic.direction === 'harder'
            ? `They solved the last item ("${clip(last.text)}"). Make this one a step harder.`
            : `They missed the last item ("${clip(last.text)}"). Make this one a step easier.`,
        ]),
    'Keep it to a few minutes, and make it stand alone.',
    ...(evidence.demonstrated.length === 0
      ? []
      : [`Do not pose on concepts already Demonstrated: ${evidence.demonstrated.join(', ')}.`]),
    ...(evidence.done.length === 0
      ? []
      : [`Do not pose on milestones already Shown or Moved on: ${evidence.done.join('; ')}.`]),
    ...(kind === 'prediction-check'
      ? [
          'Call ask_prediction_check with a short snippet on the concept the last item touched. Give it a tag the earlier items used.',
        ]
      : [
          'When the goal is not about writing code, pose a prose or worked-reasoning problem.',
          ...(probes
            ? []
            : [
                'Code running is not set up, so pose a problem answered in prose or with code the learner writes but does not run, and give no tests.',
              ]),
        ]),
  ].join('\n')
}

const FEEDBACK_GUIDANCE =
  'This attempt is a diagnostic item in a chat setting a direction for the Project. Keep the feedback short: the outcome and one line on why. Moko poses the next item or drafts the direction after your reply.'

const BETWEEN_GUIDANCE = [
  'This chat is setting a direction for the Project, and the learner is between diagnostic problems.',
  'Answer briefly. Do not pose problems, checks or quizzes yourself: Moko poses the next one below your reply. They can press "Just plan it" to stop here.',
].join('\n')

const DRAFT_GUIDANCE = [
  'This chat is setting a direction for the Project. The learner has answered the open questions, and Moko drafts a suggested direction from what they said as soon as you reply.',
  'In two or three sentences, say back what you will plan around. Do not list milestones or steps: the learner sees the suggestion as a card below your reply.',
  'Do not pose problems, checks or quizzes.',
].join('\n')

const CAP_GUIDANCE = [
  'This chat is setting a direction for the Project. It has used its turns, so Moko drafts a suggested direction from what the learner has said and tried so far as soon as you reply.',
  'In two or three sentences, answer briefly and say the suggestion rests on what you have seen so far. Do not list milestones or steps: the learner sees the suggestion as a card below your reply.',
  'Do not pose problems, checks or quizzes.',
].join('\n')

interface PlanTurn {
  stage: 'questions' | 'answers' | 'item' | 'between' | 'draft'
  guidance: string
  toolless: boolean
  finish: () => Promise<ChatPathProposedPayload | undefined>
}

type PlanTurnKind = 'text' | 'plan' | 'practice' | 'feedback' | 'prediction-check'

interface Evidence {
  demonstrated: string[]
  done: string[]
}

interface DirectionPlanner {
  turn: (
    chatId: string,
    prepared: Prepared,
    kind: PlanTurnKind,
    reused?: readonly ReuseAttempt[],
  ) => Promise<PlanTurn | undefined>
  justPlan: (projectId: string, chatId: string) => Promise<Drafted>
}

function clip(text: string, max = 160): string {
  const flat = text.replace(/\s+/gu, ' ').trim()
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`
}

function stageFor(
  plan: StoredPlan,
  kind: PlanTurnKind,
  diagnostic: Diagnostic | undefined,
): PlanTurn['stage'] | undefined {
  const asking = kind === 'text' || kind === 'plan'
  switch (plan.stage as DirectionPlanStage) {
    case 'questions':
      return asking ? 'questions' : undefined
    case 'answers':
      return kind === 'text' ? 'answers' : undefined
    case 'diagnostic':
      if (kind === 'practice' || kind === 'feedback') return 'item'
      if (kind === 'prediction-check') {
        return diagnostic?.next === 'prediction-check' ? 'item' : undefined
      }
      if (diagnostic?.next === 'draft') return 'draft'
      return kind === 'text' ? 'between' : undefined
    case 'draft':
      return asking ? 'draft' : undefined
    default:
      return undefined
  }
}

function diagnosticText(
  diagnostic: Diagnostic | undefined,
  evidence: Evidence,
): string | undefined {
  const tried = (diagnostic?.items ?? []).filter((item) => item.result !== 'open')
  const lines = [
    ...tried.map(
      (item) =>
        `- ${item.kind === 'practice' ? 'Practice problem' : 'Prediction check'}, ${item.result}: ${clip(item.text)}${item.tags.length === 0 ? '' : ` [${item.tags.join(', ')}]`}`,
    ),
    ...(evidence.demonstrated.length === 0
      ? []
      : [`- Already Demonstrated in this Project: ${evidence.demonstrated.join(', ')}`]),
  ]
  return lines.length === 0 ? undefined : ['Where the learner stands:', ...lines].join('\n')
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
      .filter((message) => message.role === 'user' && !SYNTHETIC_TEXTS.has(message.text.trim()))
      .map((message) => message.text.trim())
      .filter((text) => text !== '')

  const probesReady = (): boolean => isSetupComplete(learning.execution.read())

  const evidenceFor = (plan: StoredPlan, reused: readonly ReuseAttempt[] = []): Evidence => {
    const scope = learning.scopeState(plan.chatId, reused)
    const priorByTag = new Map<string, typeof scope.priorKnowledge>()
    for (const attempt of scope.priorKnowledge) {
      for (const tag of attempt.tags) priorByTag.set(tag, [...(priorByTag.get(tag) ?? []), attempt])
    }
    const demonstrated = [
      ...scope.byTag.filter((tag) => isDemonstrated(tag.attempts)).map((tag) => tag.tag),
      ...[...priorByTag].filter(([, attempts]) => isDemonstrated(attempts)).map(([tag]) => tag),
    ]
    const project = learning.readProject(plan.projectId)
    const statuses = new Map(project?.progress?.milestones.map((m) => [m.id, m]) ?? [])
    const done = (project?.graph?.milestones ?? [])
      .filter((m) => statuses.get(m.id)?.shown === true || statuses.get(m.id)?.movedOn === true)
      .map((m) => `${m.outcome} [${m.conceptTags.join(', ')}]`)
    return { demonstrated: [...new Set(demonstrated)], done }
  }

  const currentDirection = (projectId: string): string[] => {
    const project = learning.readProject(projectId)
    if (project?.graph === undefined) return []
    const progress = new Map(project.progress?.milestones.map((m) => [m.id, m]) ?? [])
    return [
      'This Project already has a direction, and the learner is setting a new one. Current milestones (id: outcome [tags]; status):',
      ...project.graph.milestones.map((m) => {
        const status = progress.get(m.id)
        const marks = [
          status?.status ?? 'status unknown',
          ...(status?.movedOn === true && status.status !== 'moved-on-not-shown'
            ? ['moved on']
            : []),
        ]
        return `- ${m.id}: ${m.outcome} [${m.conceptTags.join(', ')}]; ${marks.join(', ')}`
      }),
      'Ask what should change. Milestones Shown or Moved on count as done.',
    ]
  }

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
    const evidence = diagnosticText(learning.planDiagnostic(plan.chatId), evidenceFor(plan))
    const drafted = await drafter.draftDirection(plan.projectId, {
      ...(gist === undefined ? {} : { gist }),
      ...(evidence === undefined ? {} : { evidence }),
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

  const lessEvidence = (chatId: string): boolean =>
    learning.planDiagnostic(chatId, 0)?.next !== 'draft'

  const counted = (chatId: string, turns: number, stage?: DirectionPlanStage) => async () => {
    learning.plans.update(chatId, { turns: turns + 1, ...(stage === undefined ? {} : { stage }) })
    return undefined
  }

  return {
    turn: async (chatId, prepared, kind, reused) => {
      const plan = learning.plans.forChat(chatId)
      if (plan === undefined || plan.stage === 'proposed' || plan.stage === 'ended')
        return undefined
      if (plan.turns >= MAX_PLAN_TURNS) {
        if (kind !== 'text' && kind !== 'plan') return undefined
        return {
          stage: 'draft',
          toolless: true,
          guidance: CAP_GUIDANCE,
          finish: async () => {
            const ended = learning.plans.update(chatId, { stage: 'ended', turns: plan.turns + 1 })
            if (ended === undefined) return undefined
            const drafted = await draft(ended, lessEvidence(chatId), prepared)
            return drafted.ok
              ? { projectId: plan.projectId, proposal: drafted.proposal }
              : undefined
          },
        }
      }
      const diagnostic = plan.stage === 'diagnostic' ? learning.planDiagnostic(chatId) : undefined
      const stage = stageFor(plan, kind, diagnostic)
      if (stage === undefined) return undefined
      if (stage === 'questions') {
        const gist = await gistFor(plan.projectId, prepared)
        if (gist !== undefined) learning.plans.update(chatId, { gist })
        return {
          stage,
          toolless: true,
          guidance: questionsGuidance(gist, currentDirection(plan.projectId)),
          finish: counted(chatId, plan.turns, 'answers'),
        }
      }
      if (stage === 'answers') {
        return {
          stage,
          toolless: true,
          guidance: answersGuidance(evidenceFor(plan, reused), probesReady()),
          finish: counted(chatId, plan.turns, 'diagnostic'),
        }
      }
      if (stage === 'item') {
        return {
          stage,
          toolless: false,
          guidance:
            kind === 'feedback' || diagnostic === undefined
              ? FEEDBACK_GUIDANCE
              : itemGuidance(
                  kind === 'prediction-check' ? 'prediction-check' : 'practice',
                  diagnostic,
                  evidenceFor(plan, reused),
                  probesReady(),
                ),
          finish: counted(chatId, plan.turns),
        }
      }
      if (stage === 'between') {
        return {
          stage,
          toolless: true,
          guidance: BETWEEN_GUIDANCE,
          finish: counted(chatId, plan.turns),
        }
      }
      return {
        stage,
        toolless: true,
        guidance: DRAFT_GUIDANCE,
        finish: async () => {
          const updated = learning.plans.update(chatId, { stage: 'draft', turns: plan.turns + 1 })
          if (updated === undefined) return undefined
          const drafted = await draft(updated, lessEvidence(chatId), prepared)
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
      return draft(plan, lessEvidence(chatId))
    },
  }
}

export {
  createDirectionPlanner,
  DRAFT_ACTION_TEXT,
  FEEDBACK_ACTION_TEXT,
  MAX_PLAN_TURNS,
  PLAN_ACTION_TEXT,
  PRACTICE_ACTION_TEXT,
  PREDICTION_ACTION_TEXT,
}
export type { DirectionPlanner, PlanTurn, PlanTurnKind }
