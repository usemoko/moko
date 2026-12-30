import { getSupportedThinkingLevels } from '@earendil-works/pi-ai'
import type { Api, Credential, Model } from '@earendil-works/pi-ai'
import { arktypeValidator } from '@hono/arktype-validator'
import type {
  ChatConfirmationRequiredPayload,
  ChatDoneGrounding,
  ChatGroundingUnavailablePayload,
  ChatMessage,
  ChatRequest as ChatRequestBody,
  ReasoningLevel,
} from '@moko/agent-contract'
import {
  ChatDetail,
  ChatIdParams,
  ChatMilestoneRequest,
  ChatThreadRequest,
  ChatMoveRequest,
  ChatListResponse,
  ChatRequest,
  ChatSummary,
  CodeVersion,
  CodeVersionParams,
  PracticeAction,
  PracticeParams,
  PracticeProblem,
  PracticeResponse,
} from '@moko/agent-contract'
import type { LearningEffect, LearningStore, TestRunEvidence } from '@moko/learning'
import { selectExplicitGroundingExcerpts, selectGroundingExcerpts } from '@moko/learning/grounding'
import type { StoredSourcePassage } from '@moko/learning/grounding'
import { formatGuidance } from '@moko/learning/practice-format'
import type { FormatPlan } from '@moko/learning/practice-format'
import {
  acceptsOffer,
  buildTeachingPrompt,
  hasUnfinishedPractice,
  isCheckSkipText,
  offersPracticeProblem,
  requestsPracticeProblem,
} from '@moko/learning/teaching'
import type { TeachingTurnMode } from '@moko/learning/teaching'
import type { Context } from 'hono'
import { streamSSE } from 'hono/streaming'

import type { PathDrafter } from '../drafting/drafter.js'
import {
  DRAFT_ACTION_TEXT,
  FEEDBACK_ACTION_TEXT,
  JUST_PLAN_TEXT,
  PLAN_ACTION_TEXT,
  PRACTICE_ACTION_TEXT,
  PREDICTION_ACTION_TEXT,
} from '../drafting/planning.js'
import type { DirectionPlanner, PlanTurn, PlanTurnKind } from '../drafting/planning.js'
import { groundingRecipient, groundingTrainingNote } from '../grounding/policy.js'
import { reusedAttemptConfirmation } from '../grounding/reuse.js'
import type { PolicyGenerator } from '../policy-generation.js'
import type { PracticeRunner } from '../runner/practice-tests.js'
import type { ActiveModelSelection, AgentSession } from '../session.js'
import {
  attachmentGuidance,
  resolveAttachments,
  saveAttachmentTool,
  sourceCandidates,
} from './chat/attachments.js'
import { prepareCodeEditorOpening } from './chat/code-editor-tool.js'
import { prepareCodeNotes } from './chat/code-notes-tool.js'
import { prepareChatFiling } from './chat/filing-tool.js'
import { preparePathPlanning } from './chat/path-tool.js'
import { chatReaderTool, prepareProjectChatContext } from './chat/project-chat-tools.js'
import { createProjectPicker } from './chat/project-picker.js'
import { hasAttachedRepo, prepareRepoMode } from './chat/repo-mode.js'
import type { RepoMode } from './chat/repo-mode.js'
import { streamChat, writeError } from './chat/turn.js'
import type { TurnContext } from './chat/turn.js'
import { checked, factory, failOnInvalid, noContent, normalizeJsonBody } from './shared.js'

const PRACTICE_ACTION_USER_TEXT = PRACTICE_ACTION_TEXT
const DIAGNOSTIC_FORMAT_PLAN: FormatPlan = { byTag: {}, fallback: 'choice' }
const FEEDBACK_ACTION_USER_TEXT = FEEDBACK_ACTION_TEXT

const FORCED_PREDICTION_GUIDANCE =
  'The learner asked for code to predict. Call ask_prediction_check exactly once with a short snippet on what this chat is about; do not answer in text instead.'

type GroundingGate =
  | { kind: 'confirmation-required'; payload: ChatConfirmationRequiredPayload }
  | { kind: 'grounding-unavailable'; payload: ChatGroundingUnavailablePayload }

interface PreparedChat {
  history: ChatMessage[]
  model: Model<Api>
  selection: ActiveModelSelection
  accountRowId: number
  credential: Credential
  persistCompletedTurn: TurnContext['persistCompletedTurn']
  mode: TeachingTurnMode
  systemPrompt: string
  turnContext: string
  expectedAttemptId?: string
  problemId?: string
  allowFocusRevise?: boolean
  pendingCheck?: boolean
  groundingGate?: GroundingGate
  grounding?: ChatDoneGrounding
  offeredPassageIds?: ReadonlySet<string>
  reasoning?: ReasoningLevel
  repoTools?: RepoMode['tools']
  contextTools?: TurnContext['contextTools']
  filed?: TurnContext['filed']
  pathProposed?: TurnContext['pathProposed']
  codeNotes?: TurnContext['codeNotes']
  codeEditorOpened?: TurnContext['codeEditorOpened']
  formatPlan?: FormatPlan
  toolless?: boolean
  forcePrediction?: boolean
}

function planActionText(stage: string | undefined): string {
  if (stage === 'diagnostic') return DRAFT_ACTION_TEXT
  return stage === 'answers' ? JUST_PLAN_TEXT : PLAN_ACTION_TEXT
}

function resolveMode(
  c: Context,
  learning: LearningStore,
  body: ChatRequestBody,
  chat: { id: string; projectId?: string },
  history: readonly ChatMessage[],
):
  | {
      mode: TeachingTurnMode
      userText: string
      expectedAttemptId?: string
      problemId?: string
      feedback?: {
        problemId: string
        attemptId: string
        response: string
        solution: string
        tests?: TestRunEvidence
      }
      skipThisTurn: boolean
      effectsPrelude: LearningEffect[]
      forcePrediction?: boolean
    }
  | Response {
  const teaching = learning.teachingState(chat.id)
  const latest = learning.readPractice(chat.id)

  if ('action' in body && body.action === 'practice') {
    if (hasUnfinishedPractice(latest)) {
      return c.json({ error: 'finish or leave the current practice problem first' }, 409)
    }
    return {
      mode: 'problem',
      userText: PRACTICE_ACTION_USER_TEXT,
      skipThisTurn: false,
      effectsPrelude: [],
    }
  }

  if ('action' in body && body.action === 'feedback') {
    const problem = learning.readPracticeById(chat.id, body.problemId)
    if (problem === null) {
      return c.json({ error: `unknown practice problem: ${body.problemId}` }, 404)
    }
    if (problem.status !== 'submitted' || problem.attempt === undefined) {
      return c.json({ error: 'feedback requires a submitted attempt' }, 409)
    }
    if (problem.attempt.feedback !== undefined) {
      return c.json({ error: 'feedback was already given for this attempt' }, 409)
    }
    const solution = learning.practiceSolution(chat.id, problem.id)
    if (solution === undefined) {
      return c.json({ error: 'feedback requires a submitted attempt' }, 409)
    }
    const tests = learning.tests.evidence(problem.id, problem.attempt.id)
    return {
      mode: 'feedback',
      userText: FEEDBACK_ACTION_USER_TEXT,
      expectedAttemptId: problem.attempt.id,
      feedback: {
        problemId: problem.id,
        attemptId: problem.attempt.id,
        response: problem.attempt.response,
        solution,
        ...(tests !== undefined ? { tests } : {}),
      },
      skipThisTurn: false,
      effectsPrelude: [],
    }
  }

  if ('action' in body && body.action === 'plan') {
    const stage = learning.plans.forChat(chat.id)?.stage
    return {
      mode: 'normal',
      userText: planActionText(stage),
      skipThisTurn: false,
      effectsPrelude: [],
    }
  }

  if ('action' in body && body.action === 'prediction-check') {
    if (latest !== null && latest.status === 'active') {
      return c.json({ error: 'finish or leave the current practice problem first' }, 409)
    }
    if (teaching.pendingCheck) {
      return c.json({ error: 'answer or skip the open check first' }, 409)
    }
    return {
      mode: 'normal',
      userText: PREDICTION_ACTION_TEXT,
      forcePrediction: true,
      skipThisTurn: false,
      effectsPrelude: [],
    }
  }

  if (!('text' in body)) {
    return c.json({ error: 'invalid chat request' }, 400)
  }
  const text = body.text
  const skipThisTurn = teaching.pendingCheck && isCheckSkipText(text)
  const effectsPrelude: LearningEffect[] = []
  if (skipThisTurn) {
    effectsPrelude.push({ kind: 'skip' })
  } else if (teaching.pendingCheck) {
    effectsPrelude.push({ kind: 'answered-check' })
  }

  if (latest !== null && latest.status === 'active') {
    return {
      mode: 'help',
      userText: text,
      problemId: latest.id,
      skipThisTurn,
      effectsPrelude,
    }
  }

  const lastReply = history.findLast((message) => message.role === 'assistant')
  const acceptedOffer =
    lastReply !== undefined && offersPracticeProblem(lastReply.text) && acceptsOffer(text)
  if (!hasUnfinishedPractice(latest) && (requestsPracticeProblem(text) || acceptedOffer)) {
    return {
      mode: 'problem',
      userText: text,
      skipThisTurn,
      effectsPrelude,
    }
  }

  return {
    mode: 'normal',
    userText: text,
    skipThisTurn,
    effectsPrelude,
  }
}

function groundingCitations(
  excerpts: StoredSourcePassage[],
): { sourceId: string; name: string; page?: number }[] {
  const seen = new Set<string>()
  const sources: { sourceId: string; name: string; page?: number }[] = []
  for (const excerpt of excerpts) {
    const key = `${excerpt.sourceId}\0${excerpt.page ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    sources.push({
      sourceId: excerpt.sourceId,
      name: excerpt.sourceName,
      ...(excerpt.page !== undefined ? { page: excerpt.page } : {}),
    })
  }
  return sources
}

async function resolveGrounding(input: {
  learning: LearningStore
  session: AgentSession
  selection: ActiveModelSelection
  projectId: string | undefined
  query: string
  body: ChatRequestBody
  required?: boolean
}): Promise<{
  gate?: GroundingGate
  excerpts?: StoredSourcePassage[]
  grounding?: ChatDoneGrounding
  invalidSources?: boolean
}> {
  const { learning, session, selection, projectId, query, body, required = false } = input
  if (projectId === undefined) return {}
  if (body.grounding === 'general-help') {
    return { grounding: { kind: 'general-help', sources: [] } }
  }

  const passages = learning.sources.passages(projectId)
  const sourceIds = 'text' in body ? body.sourceIds : undefined
  if (!required && (passages === undefined || passages.length === 0)) return {}

  const excludeIds = new Set(learning.withheldSolutionPassageIds(projectId))
  const excerpts = sourceIds?.length
    ? selectExplicitGroundingExcerpts(passages ?? [], query, sourceIds, excludeIds)
    : selectGroundingExcerpts(passages ?? [], query, undefined, { excludeIds })
  if (excerpts === undefined) return { invalidSources: true }
  if (!required && excerpts.length === 0) return {}

  const accounts = await session.listAccounts()
  const selected = accounts.find(
    (account) => account.provider === selection.provider && account.key === selection.account,
  )
  const eligible = selected?.groundingEligible === true

  if (!eligible) {
    return {
      gate: {
        kind: 'grounding-unavailable',
        payload: {
          projectId,
          provider: selection.provider,
          account: selection.account,
          eligibleAccounts: accounts.filter((account) => account.groundingEligible),
        },
      },
    }
  }

  if (!learning.grounding.isConfirmed(projectId, selection.provider, selection.account)) {
    return {
      gate: {
        kind: 'confirmation-required',
        payload: {
          projectId,
          provider: selection.provider,
          account: selection.account,
          dataKind: 'source-excerpts',
          recipient: groundingRecipient(selected!),
          trainingNote: groundingTrainingNote(selected!),
        },
      },
    }
  }

  return { excerpts, grounding: { kind: 'grounded', sources: groundingCitations(excerpts) } }
}

async function omitGroundedHistory(input: {
  learning: LearningStore
  session: AgentSession
  selection: ActiveModelSelection
  projectId: string | undefined
  body: ChatRequestBody
}): Promise<boolean> {
  const { learning, session, selection, projectId, body } = input
  if (projectId === undefined) return false
  if (body.grounding === 'general-help') return true
  if (learning.withheldSolutionPassageIds(projectId).length > 0) return true
  const accounts = await session.listAccounts()
  const selected = accounts.find(
    (account) => account.provider === selection.provider && account.key === selection.account,
  )
  if (selected?.groundingEligible !== true) return true
  return !learning.grounding.isConfirmed(projectId, selection.provider, selection.account)
}

function isEmptyReply(message: ChatMessage | undefined): boolean {
  return message?.role === 'assistant' && message.text.trim() === ''
}

function withoutEmptyExchanges(messages: readonly ChatMessage[]): ChatMessage[] {
  return messages.filter(
    (message, index) =>
      !isEmptyReply(message) && !(message.role === 'user' && isEmptyReply(messages[index + 1])),
  )
}

function projectProviderHistory(
  messages: readonly ChatMessage[],
  omitGrounded: boolean,
): readonly ChatMessage[] {
  const answered = withoutEmptyExchanges(messages)
  if (!omitGrounded) return answered
  return answered.filter(
    (message) => message.role !== 'assistant' || message.grounding?.kind !== 'grounded',
  )
}

function groundingQuery(input: {
  mode: TeachingTurnMode
  userText: string
  projectGoal: string | undefined
  feedback?: { response: string; solution: string; problemId: string; attemptId: string }
  practiceStatement: string | undefined
}): string {
  if (input.mode === 'problem' && input.userText === PRACTICE_ACTION_USER_TEXT) {
    return input.projectGoal ?? ''
  }
  if (input.mode === 'feedback' && input.userText === FEEDBACK_ACTION_USER_TEXT) {
    const parts = [input.practiceStatement, input.feedback?.response].filter(
      (part): part is string => typeof part === 'string' && part.trim().length > 0,
    )
    return parts.join('\n')
  }
  return input.userText
}

async function resolveTurn(
  c: Context,
  session: AgentSession,
  learning: LearningStore,
  body: ChatRequestBody,
  drafter?: PathDrafter,
  planner?: DirectionPlanner,
): Promise<PreparedChat | Response> {
  const chatId = body.chatId
  if (!learning.hasChat(chatId)) {
    return c.json({ error: `unknown chat: ${chatId}` }, 404)
  }

  const uploads = 'text' in body ? (body.attachments ?? []) : []
  const attachments =
    uploads.length > 0
      ? await resolveAttachments(uploads, () => learning.codeVersions.reserve(chatId))
      : []
  if (!Array.isArray(attachments)) {
    return c.json({ error: attachments.error }, attachments.status)
  }
  const sourceFiles = sourceCandidates(attachments)
  if ('text' in body && body.codeFeedback !== undefined) {
    learning.codeVersions.dismissNotes(chatId, body.codeFeedback.dismissedNoteIds)
  }

  const preparation = await session.prepareTurn()
  if (preparation.status === 'no-account') {
    return c.json({ error: 'sign in before chatting' }, 401)
  }
  if (preparation.status === 'no-selection') {
    return c.json({ error: 'select a model before chatting' }, 409)
  }
  if (preparation.status === 'catalog-unavailable') {
    return c.json({ error: 'model catalog temporarily unavailable' }, 502)
  }
  const reasoning = 'text' in body ? body.reasoning : undefined
  if (reasoning !== undefined) {
    const known = session.models.getModel(
      preparation.selection.provider,
      preparation.selection.model,
    )
    const levels =
      known && preparation.model.reasoning ? getSupportedThinkingLevels(preparation.model) : []
    if (!levels.some((level) => level !== 'off') || !levels.includes(reasoning)) {
      return c.json({ error: 'The selected model does not support this reasoning level.' }, 400)
    }
  }
  const detail = learning.readChat(chatId, { forProvider: true })
  if (detail === undefined) {
    return c.json({ error: `unknown chat: ${chatId}` }, 404)
  }

  const modeResult = resolveMode(c, learning, body, detail.chat, detail.messages)
  if (modeResult instanceof Response) {
    return modeResult
  }

  const teaching = learning.teachingState(chatId)
  const learnerPractice = learning.readPractice(chatId)
  const practice =
    learnerPractice !== null &&
    (learnerPractice.status === 'submitted' || learnerPractice.status === 'revealed')
      ? { ...learnerPractice, solution: learning.practiceSolution(chatId, learnerPractice.id) }
      : learnerPractice
  const project =
    detail.chat.projectId !== undefined
      ? (learning.readProject(detail.chat.projectId) ?? null)
      : null
  const practiceSkipped = learning.practiceSkipped(chatId)

  const feedbackProblem =
    modeResult.feedback !== undefined
      ? learning.readPracticeById(chatId, modeResult.feedback.problemId)
      : null
  const sourceBackedFeedback =
    feedbackProblem !== null && learning.isSourceBackedPractice(chatId, feedbackProblem.id)
  if (sourceBackedFeedback && body.grounding === 'general-help') {
    return c.json(
      {
        error:
          'Select an eligible account and confirm Project sources to get feedback on this problem.',
      },
      409,
    )
  }
  const query = groundingQuery({
    mode: modeResult.mode,
    userText: modeResult.userText,
    projectGoal: project?.goal,
    feedback: modeResult.feedback,
    practiceStatement:
      feedbackProblem?.statement ??
      (modeResult.mode === 'feedback' ? practice?.statement : undefined),
  })

  const reference = 'text' in body ? body.discussion : undefined
  const projectChallenge = reference?.scope === 'project-focus'
  const generalHelp = body.grounding === 'general-help'
  const explicitSources = 'text' in body && (body.sourceIds?.length ?? 0) > 0
  if (explicitSources && (project === null || generalHelp || projectChallenge)) {
    return c.json(
      {
        error:
          'Project source references require a Project and cannot be combined with general help or Project discussion.',
      },
      400,
    )
  }
  const grounding =
    projectChallenge && !generalHelp
      ? {}
      : await resolveGrounding({
          learning,
          session,
          selection: preparation.selection,
          projectId: detail.chat.projectId,
          query,
          body,
          required: sourceBackedFeedback || hasAttachedRepo(learning, detail.chat.projectId),
        })
  if (
    grounding.invalidSources ||
    (explicitSources && grounding.excerpts === undefined && grounding.gate === undefined)
  ) {
    return c.json(
      { error: 'One or more Project source references are unavailable or unusable.' },
      400,
    )
  }
  const omitGrounded =
    projectChallenge ||
    explicitSources ||
    (detail.messages.some(
      (message) => message.role === 'assistant' && message.grounding?.kind === 'grounded',
    ) &&
      (await omitGroundedHistory({
        learning,
        session,
        selection: preparation.selection,
        projectId: detail.chat.projectId,
        body,
      })))
  if (!learning.hasChat(chatId)) {
    return c.json({ error: `unknown chat: ${chatId}` }, 404)
  }

  const projectDiscussion =
    reference?.scope === 'project-focus' && project !== null
      ? learning.focus.resolveProjectDiscussion(project.id, reference)
      : undefined
  const discussion =
    reference?.scope === 'focus'
      ? learning.focus.resolveDiscussion(chatId, reference)
      : projectDiscussion
  if (reference !== undefined && discussion === undefined) {
    return c.json({ error: 'discussion reference is not in the current Focus scope' }, 400)
  }
  const discussionDependencies = projectDiscussion?.reuseDependencies ?? []
  const includeDiscussion =
    discussion !== undefined && !(generalHelp && discussionDependencies.length > 0)
  const reusedAttempts =
    project === null || generalHelp || projectChallenge || grounding.gate !== undefined
      ? []
      : learning.reuse.select(project.id, query)
  const reuseDependencies = generalHelp ? [] : [...reusedAttempts, ...discussionDependencies]
  const { provider, account } = preparation.selection
  const groundingGate =
    grounding.gate ??
    (project !== null &&
    reuseDependencies.length > 0 &&
    !learning.reuse.isConfirmed(project.id, provider, account)
      ? {
          kind: 'confirmation-required' as const,
          payload: await reusedAttemptConfirmation(
            session,
            preparation.selection,
            project.id,
            reuseDependencies,
          ),
        }
      : undefined)

  const planKind: PlanTurnKind | undefined =
    'action' in body ? body.action : modeResult.mode === 'normal' ? 'text' : undefined
  const planTurn: PlanTurn | undefined =
    planKind !== undefined && planner !== undefined
      ? await planner.turn(chatId, preparation, planKind, reusedAttempts)
      : undefined
  if (
    'action' in body &&
    body.action === 'plan' &&
    planTurn?.stage !== 'questions' &&
    planTurn?.stage !== 'draft'
  ) {
    return c.json({ error: 'this chat has nothing to plan yet' }, 409)
  }
  if (modeResult.forcePrediction === true && planTurn === undefined) {
    const open = learning.plans.forChat(chatId)
    if (open !== undefined && open.stage !== 'proposed' && open.stage !== 'ended') {
      return c.json({ error: 'the diagnostic is not ready for a prediction check' }, 409)
    }
  }

  const discussionContext = !includeDiscussion
    ? undefined
    : {
        claimText: discussion.claim.text,
        uncertain: discussion.claim.uncertain,
        projectScope: projectDiscussion !== undefined,
        attempts: discussion.attempts.map((attempt) => ({
          attemptId: attempt.attemptId,
          problemId: attempt.problemId,
          statement: attempt.statement,
          response: attempt.response,
          classification: attempt.classification,
          originProject: projectDiscussion?.claim.reuseOrigins?.find(
            (origin) => origin.attemptId === attempt.attemptId,
          )?.projectLabel,
          help: attempt.help.map(({ kind, text }) => ({ kind, text })),
          ...(attempt.feedback !== null ? { feedback: { text: attempt.feedback.text } } : {}),
          corrections: attempt.corrections.map(({ text }) => ({ text })),
        })),
      }

  const topic = project === null && detail.chat.title !== '' ? detail.chat.title : undefined
  const activeTags = learning.conceptTags([
    ...(feedbackProblem !== null ? [feedbackProblem.id] : []),
    ...(practice !== null && practice.status !== 'revealed' && practice.status !== 'skipped'
      ? [practice.id]
      : []),
    ...(discussionContext?.attempts.map(({ problemId }) => problemId) ?? []),
  ])
  const scopeState = learning.scopeState(chatId, reusedAttempts)

  const policyScope =
    project !== null
      ? { kind: 'project' as const, id: project.id }
      : { kind: 'chat' as const, id: chatId }
  const turnPolicy = learning.policy.forTurn(policyScope, activeTags)
  const {
    stable: systemPrompt,
    tail: teachingTail,
    trace,
  } = buildTeachingPrompt({
    mode: modeResult.mode,
    policy: turnPolicy,
    profile: learning.profile.promptEntries(),
    activeTags,
    scopeState,
    project,
    topic,
    practice,
    omitPracticeSolution: practice !== null && learning.isSourceBackedPractice(chatId, practice.id),
    pendingCheck: teaching.pendingCheck,
    skippedChecks: teaching.skippedChecks,
    skipThisTurn: modeResult.skipThisTurn,
    practiceSkipped,
    feedback: modeResult.feedback,
    sourceExcerpts: grounding.excerpts?.map((excerpt) => ({
      id: excerpt.id,
      sourceName: excerpt.sourceName,
      text: excerpt.text,
      ...(excerpt.page !== undefined ? { page: excerpt.page } : {}),
    })),
    reusedAttempts,
    ...(discussionContext !== undefined ? { discussion: discussionContext } : {}),
  })

  const formatPlan =
    modeResult.mode !== 'problem'
      ? undefined
      : planTurn?.stage === 'item'
        ? DIAGNOSTIC_FORMAT_PLAN
        : learning.formatPlan(chatId)
  const formatSection = formatPlan !== undefined ? formatGuidance(formatPlan) : undefined

  const repoMode =
    project !== null && grounding.grounding?.kind === 'grounded'
      ? await prepareRepoMode(learning, project, planTurn !== undefined)
      : undefined

  const ordinary =
    modeResult.mode === 'normal' && planTurn === undefined && modeResult.forcePrediction !== true
  const filing = ordinary
    ? prepareChatFiling(
        learning,
        detail.chat,
        createProjectPicker(session, preparation.model, preparation.credential),
      )
    : undefined
  const planning = ordinary
    ? preparePathPlanning(
        learning,
        detail.chat,
        drafter === undefined ? undefined : { drafter, prepared: preparation },
      )
    : undefined
  const codeNotes = ordinary
    ? prepareCodeNotes(learning, {
        chatId,
        attachments,
        practice: learnerPractice,
        hintStart: turnPolicy.levels.hint_start,
      })
    : undefined
  const editor = ordinary ? prepareCodeEditorOpening() : undefined
  const projectContext = ordinary
    ? prepareProjectChatContext(learning, detail.chat, {
        omitGrounded,
        newChat: detail.messages.length === 0,
        provider: preparation.selection.provider,
        account: preparation.selection.account,
      })
    : undefined
  const turnContext = [
    teachingTail,
    ...(formatSection !== undefined ? [formatSection] : []),
    ...(projectContext !== undefined ? [projectContext.guidance] : []),
    ...(planning !== undefined ? [planning.guidance] : []),
    ...(filing !== undefined ? [filing.guidance] : []),
    ...(codeNotes !== undefined ? [codeNotes.guidance] : []),
    ...(editor !== undefined ? [editor.guidance] : []),
    ...(planTurn !== undefined ? [planTurn.guidance] : []),
    ...(modeResult.forcePrediction === true ? [FORCED_PREDICTION_GUIDANCE] : []),
    ...(sourceFiles.length > 0 && detail.chat.projectId !== undefined && ordinary
      ? [attachmentGuidance(sourceFiles)]
      : []),
  ].join('\n\n')
  const chatReader =
    detail.chat.projectId !== undefined && (ordinary || planTurn !== undefined)
      ? chatReaderTool(learning, {
          chatId,
          projectId: detail.chat.projectId,
          provider: preparation.selection.provider,
          account: preparation.selection.account,
          omitGrounded,
        })
      : undefined
  const contextTools = [
    ...(chatReader !== undefined ? [chatReader] : []),
    ...(planning?.tools ?? []),
    ...(filing !== undefined ? [filing.tool] : []),
    ...(codeNotes?.tool !== undefined ? [codeNotes.tool] : []),
    ...(editor !== undefined ? [editor.tool] : []),
    ...(sourceFiles.length > 0 && detail.chat.projectId !== undefined && ordinary
      ? [saveAttachmentTool(learning, detail.chat.projectId, sourceFiles)]
      : []),
  ]

  const history: ChatMessage[] = [
    ...projectProviderHistory(detail.messages, omitGrounded),
    {
      role: 'user',
      text: modeResult.userText,
      createdAt: Date.now(),
      ...(attachments.length > 0 ? { attachments } : {}),
    },
  ]

  const prelude = modeResult.effectsPrelude
  return {
    history,
    model: preparation.model,
    selection: preparation.selection,
    accountRowId: preparation.accountRowId,
    credential: preparation.credential,
    mode: modeResult.mode,
    systemPrompt,
    turnContext: repoMode !== undefined ? `${turnContext}\n\n${repoMode.guidance}` : turnContext,
    ...(contextTools.length > 0 ? { contextTools } : {}),
    ...(filing !== undefined ? { filed: filing.apply } : {}),
    ...(planning !== undefined ? { pathProposed: planning.apply } : {}),
    ...(planTurn !== undefined
      ? { pathProposed: planTurn.finish, ...(planTurn.toolless ? { toolless: true } : {}) }
      : {}),
    ...(modeResult.forcePrediction === true ? { forcePrediction: true } : {}),
    ...(codeNotes !== undefined ? { codeNotes: codeNotes.apply } : {}),
    ...(editor !== undefined ? { codeEditorOpened: editor.apply } : {}),
    ...(formatPlan !== undefined ? { formatPlan } : {}),
    ...(repoMode !== undefined ? { repoTools: repoMode.tools } : {}),
    ...(reasoning !== undefined ? { reasoning } : {}),
    expectedAttemptId: modeResult.expectedAttemptId,
    problemId: modeResult.problemId,
    ...(includeDiscussion && modeResult.mode === 'normal' ? { allowFocusRevise: true } : {}),
    ...(teaching.pendingCheck && modeResult.mode === 'normal' && !modeResult.skipThisTurn
      ? { pendingCheck: true }
      : {}),
    ...(groundingGate !== undefined ? { groundingGate } : {}),
    ...(grounding.grounding !== undefined ? { grounding: grounding.grounding } : {}),
    ...(grounding.excerpts !== undefined && grounding.excerpts.length > 0
      ? { offeredPassageIds: new Set(grounding.excerpts.map((excerpt) => excerpt.id)) }
      : {}),
    persistCompletedTurn: (reply, effects) => {
      if (
        !learning.commitTurn(chatId, modeResult.userText, reply, [...prelude, ...effects], {
          reuseAttemptIds: [...new Set(reuseDependencies.map(({ attemptId }) => attemptId))],
          ...(includeDiscussion && reference !== undefined ? { discussion: reference } : {}),
          trace,
          ...(attachments.length > 0 ? { attachments } : {}),
        })
      ) {
        return learning.hasChat(chatId)
          ? 'The reply could not be saved.'
          : 'Chat was deleted before the reply could be saved.'
      }
      return undefined
    },
  }
}
function createChatHandlers(
  session: AgentSession,
  learning: LearningStore,
  generator?: PolicyGenerator,
  runner?: PracticeRunner,
  drafter?: PathDrafter,
  planner?: DirectionPlanner,
) {
  const inflight = new Set<string>()

  return {
    list: factory.createHandlers((c) => {
      const payload = checked(ChatListResponse, { chats: learning.listChats() })
      return c.json(payload)
    }),

    create: factory.createHandlers((c) => {
      const payload = checked(ChatSummary, learning.createChat())
      return c.json(payload, 201)
    }),

    get: factory.createHandlers(arktypeValidator('param', ChatIdParams, failOnInvalid), (c) => {
      const { chatId } = c.req.valid('param')
      const detail = learning.readChat(chatId)
      if (detail === undefined) {
        return c.json({ error: `unknown chat: ${chatId}` }, 404)
      }
      return c.json(checked(ChatDetail, detail), 200)
    }),

    delete: factory.createHandlers(arktypeValidator('param', ChatIdParams, failOnInvalid), (c) => {
      const { chatId } = c.req.valid('param')
      if (!learning.deleteChat(chatId)) {
        return c.json({ error: `unknown chat: ${chatId}` }, 404)
      }
      return noContent()
    }),

    codeVersion: factory.createHandlers(
      arktypeValidator('param', CodeVersionParams, failOnInvalid),
      (c) => {
        const { chatId, codeVersionId } = c.req.valid('param')
        const version = learning.codeVersions.read(chatId, codeVersionId)
        if (version === undefined) {
          return c.json({ error: `unknown code version: ${codeVersionId}` }, 404)
        }
        return c.json(checked(CodeVersion, version), 200)
      },
    ),

    move: factory.createHandlers(
      arktypeValidator('param', ChatIdParams, failOnInvalid),
      arktypeValidator('json', ChatMoveRequest, failOnInvalid),
      (c) => {
        const { chatId } = c.req.valid('param')
        const { projectId } = c.req.valid('json')
        const moved = learning.moveChat(chatId, projectId)
        if (moved === undefined) {
          return c.json({ error: `unknown chat or project: ${chatId}` }, 404)
        }
        return c.json(checked(ChatSummary, moved), 200)
      },
    ),

    thread: factory.createHandlers(
      arktypeValidator('param', ChatIdParams, failOnInvalid),
      normalizeJsonBody,
      arktypeValidator('json', ChatThreadRequest, failOnInvalid),
      (c) => {
        const { chatId } = c.req.valid('param')
        const { thread } = c.req.valid('json')
        const labelled = learning.setChatThread(chatId, thread)
        if (labelled === undefined) {
          return c.json({ error: `unknown Project chat: ${chatId}` }, 404)
        }
        return c.json(checked(ChatSummary, labelled), 200)
      },
    ),

    milestone: factory.createHandlers(
      arktypeValidator('param', ChatIdParams, failOnInvalid),
      normalizeJsonBody,
      arktypeValidator('json', ChatMilestoneRequest, failOnInvalid),
      (c) => {
        const { chatId } = c.req.valid('param')
        const { milestoneId } = c.req.valid('json')
        const result = learning.setChatMilestone(chatId, milestoneId)
        if (result === 'unknown-chat') {
          return c.json({ error: `unknown chat: ${chatId}` }, 404)
        }
        if (result === 'unknown-milestone') {
          return c.json({ error: `unknown milestone: ${milestoneId}` }, 400)
        }
        return c.json(checked(ChatSummary, result), 200)
      },
    ),

    practice: factory.createHandlers(
      arktypeValidator('param', ChatIdParams, failOnInvalid),
      (c) => {
        const { chatId } = c.req.valid('param')
        if (!learning.hasChat(chatId)) {
          return c.json({ error: `unknown chat: ${chatId}` }, 404)
        }
        const problem = learning.readPractice(chatId)
        return c.json(checked(PracticeResponse, { problem }), 200)
      },
    ),

    practiceAction: factory.createHandlers(
      arktypeValidator('param', PracticeParams, failOnInvalid),
      normalizeJsonBody,
      arktypeValidator('json', PracticeAction, failOnInvalid),
      (c) => {
        const { chatId, problemId } = c.req.valid('param')
        const action = c.req.valid('json')
        if (!learning.hasChat(chatId)) {
          return c.json({ error: `unknown chat: ${chatId}` }, 404)
        }
        const detail = learning.readChat(chatId)
        if (detail === undefined) {
          return c.json({ error: `unknown chat: ${chatId}` }, 404)
        }
        if (inflight.has(chatId)) {
          return c.json({ error: 'a turn is already in progress for this chat' }, 409)
        }

        const updated = learning.practiceAction(chatId, problemId, action)
        if (updated === null) {
          if (learning.readPracticeById(chatId, problemId) === null) {
            return c.json({ error: `unknown practice problem: ${problemId}` }, 404)
          }
          return c.json({ error: 'invalid practice action for this problem state' }, 409)
        }
        return c.json(checked(PracticeProblem, updated), 200)
      },
    ),

    chat: factory.createHandlers(
      normalizeJsonBody,
      arktypeValidator('json', ChatRequest, failOnInvalid),
      async (c) => {
        const body = c.req.valid('json')
        const chatId = body.chatId
        if (inflight.has(chatId)) {
          return c.json({ error: 'a turn is already in progress for this chat' }, 409)
        }
        inflight.add(chatId)

        try {
          const prepared = await resolveTurn(c, session, learning, body, drafter, planner)
          if (prepared instanceof Response) {
            inflight.delete(chatId)
            return prepared
          }

          if (prepared.groundingGate === undefined) {
            generator?.afterTurn(chatId, prepared)
          }
          return streamSSE(c, async (stream) => {
            try {
              if (prepared.groundingGate !== undefined) {
                await stream.writeSSE({
                  event: prepared.groundingGate.kind,
                  data: JSON.stringify(prepared.groundingGate.payload),
                })
                return
              }

              const ctx: TurnContext = {
                stream,
                session,
                model: prepared.model,
                selection: prepared.selection,
                accountRowId: prepared.accountRowId,
                credential: prepared.credential,
                history: prepared.history,
                committed: 0,
                persistCompletedTurn: prepared.persistCompletedTurn,
                mode: prepared.mode,
                chatId,
                systemPrompt: prepared.systemPrompt,
                turnContext: prepared.turnContext,
                ...(prepared.repoTools !== undefined ? { repoTools: prepared.repoTools } : {}),
                ...(prepared.contextTools !== undefined
                  ? { contextTools: prepared.contextTools }
                  : {}),
                ...(prepared.filed !== undefined ? { filed: prepared.filed } : {}),
                ...(prepared.pathProposed !== undefined
                  ? { pathProposed: prepared.pathProposed }
                  : {}),
                ...(prepared.codeNotes !== undefined ? { codeNotes: prepared.codeNotes } : {}),
                ...(prepared.codeEditorOpened !== undefined
                  ? { codeEditorOpened: prepared.codeEditorOpened }
                  : {}),
                ...(prepared.reasoning !== undefined ? { reasoning: prepared.reasoning } : {}),
                ...(prepared.toolless === true ? { toolless: true } : {}),
                ...(prepared.forcePrediction === true ? { forcePrediction: true } : {}),
                expectedAttemptId: prepared.expectedAttemptId,
                problemId: prepared.problemId,
                allowFocusRevise: prepared.allowFocusRevise,
                pendingCheck: prepared.pendingCheck,
                ...(runner !== undefined ? { runner } : {}),
                ...(prepared.formatPlan !== undefined ? { formatPlan: prepared.formatPlan } : {}),
                announcedAdaptations: () => learning.adaptation.latestAnnounced(chatId),
                allowTeachingNote: prepared.mode === 'normal' || prepared.mode === 'help',
                recordedNotes: (effects) =>
                  effects.flatMap((effect) => {
                    if (effect.kind !== 'teaching-note') return []
                    const note = learning.notes.read(chatId, effect.note.id)
                    return note === undefined ? [] : [note]
                  }),
                ...(prepared.grounding !== undefined ? { grounding: prepared.grounding } : {}),
                ...(prepared.offeredPassageIds !== undefined
                  ? { offeredPassageIds: prepared.offeredPassageIds }
                  : {}),
              }
              await streamChat(ctx)
            } catch (error) {
              const message = error instanceof Error ? error.message : String(error)
              const safe =
                prepared.mode === 'help' ||
                prepared.mode === 'problem' ||
                prepared.mode === 'feedback'
                  ? 'The model could not complete this turn.'
                  : message
              await writeError(stream, safe)
            } finally {
              inflight.delete(chatId)
              stream.close()
            }
          })
        } catch (error) {
          inflight.delete(chatId)
          throw error
        }
      },
    ),
  }
}

export { createChatHandlers }
