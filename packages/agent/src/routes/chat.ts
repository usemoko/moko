import type { Api, Credential, Model } from '@earendil-works/pi-ai'
import { arktypeValidator } from '@hono/arktype-validator'
import type {
  ChatConfirmationRequiredPayload,
  ChatDoneGrounding,
  ChatGroundingUnavailablePayload,
  ChatMessage,
  ChatRequest as ChatRequestBody,
} from '@moko/agent-contract'
import {
  ChatDetail,
  ChatIdParams,
  ChatListResponse,
  ChatRequest,
  ChatSummary,
  PracticeAction,
  PracticeParams,
  PracticeProblem,
  PracticeResponse,
} from '@moko/agent-contract'
import type { LearningEffect, LearningStore } from '@moko/learning'
import { selectGroundingExcerpts } from '@moko/learning/grounding'
import type { StoredSourcePassage } from '@moko/learning/grounding'
import {
  buildTeachingSystemPrompt,
  hasUnfinishedPractice,
  isCheckSkipText,
  requestsPracticeProblem,
} from '@moko/learning/teaching'
import type { TeachingTurnMode } from '@moko/learning/teaching'
import type { Context } from 'hono'
import { streamSSE } from 'hono/streaming'

import { groundingRecipient, groundingTrainingNote } from '../grounding/policy.js'
import { reusedAttemptConfirmation } from '../grounding/reuse.js'
import type { ActiveModelSelection, AgentSession } from '../session.js'
import { streamChat, writeError } from './chat/turn.js'
import type { TurnContext } from './chat/turn.js'
import { checked, factory, failOnInvalid, noContent, normalizeJsonBody } from './shared.js'

/**
 * Chat HTTP surface for the gui (specs #85–#88, #98).
 *
 * CRUD:
 *   GET    /chats           list chat summaries
 *   POST   /chats           create an empty Standalone chat (201 ChatSummary)
 *   GET    /chats/:chatId   chat detail + messages (404 when missing)
 *   DELETE /chats/:chatId   remove chat + messages (204 / 404)
 *
 * Practice (Standalone and Project chats):
 *   GET  /chats/:chatId/practice                 current/latest problem projection
 *   POST /chats/:chatId/practice/:problemId      Focus action → PracticeProblem
 *
 * `POST /chat` accepts `{ chatId, text }` | `{ chatId, action:'practice' }` |
 * `{ chatId, action:'feedback', problemId }`. Streams the model's reply over
 * SSE, commits user + assistant (+ learning effects) atomically before
 * terminal `done`, and may emit a `practice` frame first when a problem opens.
 * Help turns may also emit `hint-offered` / `solution-seen` after commit.
 *
 * SSE events:
 *   delta                   {text}
 *   practice                {id,statement}
 *   hint-offered            {problemId,id}
 *   solution-seen           {problemId}
 *   confirmation-required   grounding gate (no provider)
 *   grounding-unavailable   grounding gate (no provider)
 *   done                    {text, provider, account, model, grounding?}
 *   error                   {message}
 */

/** Synthetic user text for action-only turns (not shown as freeform intent). */
const PRACTICE_ACTION_USER_TEXT = 'Please give me a fresh practice problem.'
const FEEDBACK_ACTION_USER_TEXT = 'Please give feedback on my submitted attempt.'

/** Short-circuit grounding SSE (no provider call). */
type GroundingGate =
  | { kind: 'confirmation-required'; payload: ChatConfirmationRequiredPayload }
  | { kind: 'grounding-unavailable'; payload: ChatGroundingUnavailablePayload }

/** A validated chat request: the turn inputs the SSE stream closes over. */
interface PreparedChat {
  history: ChatMessage[]
  model: Model<Api>
  selection: ActiveModelSelection
  accountRowId: number
  credential: Credential
  persistCompletedTurn: TurnContext['persistCompletedTurn']
  mode: TeachingTurnMode
  systemPrompt: string
  expectedAttemptId?: string
  problemId?: string
  /** Validated Focus discussion unlocks revise_focus. */
  allowFocusRevise?: boolean
  /** When set, stream emits this frame and closes without calling the provider. */
  groundingGate?: GroundingGate
  /** Optional done.grounding label when the provider turn completes. */
  grounding?: ChatDoneGrounding
  /** Passage ids offered this turn (solutionPassageIds must be a subset). */
  offeredPassageIds?: ReadonlySet<string>
}

/**
 * Resolves turn mode from the request body + store eligibility.
 * Returns a Response when the action is not allowed.
 */
function resolveMode(
  c: Context,
  learning: LearningStore,
  body: ChatRequestBody,
  chat: { id: string; projectId?: string },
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
      }
      skipThisTurn: boolean
      effectsPrelude: LearningEffect[]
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
    const solution = problem.solution
    if (solution === undefined) {
      return c.json({ error: 'feedback requires a submitted attempt' }, 409)
    }
    return {
      mode: 'feedback',
      userText: FEEDBACK_ACTION_USER_TEXT,
      expectedAttemptId: problem.attempt.id,
      feedback: {
        problemId: problem.id,
        attemptId: problem.attempt.id,
        response: problem.attempt.response,
        solution,
      },
      skipThisTurn: false,
      effectsPrelude: [],
    }
  }

  // Text turn (ChatRequest text variant).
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

  // Active practice (Get help): help tools only — left stays normal teaching.
  if (latest !== null && latest.status === 'active') {
    return {
      mode: 'help',
      userText: text,
      problemId: latest.id,
      skipThisTurn,
      effectsPrelude,
    }
  }

  if (!hasUnfinishedPractice(latest) && requestsPracticeProblem(text)) {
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

// Check the chat before preparing auth, then load history only if both are
// still usable. A deletion during auth refresh must not reach the provider.

/** Unique source citations for done.grounding.kind grounded. */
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

/**
 * Project grounding gate: relevant passages → general-help / ineligible /
 * unconfirmed / confirmed excerpts. Empty relevant set → no gate.
 *
 * Query text is the learner message for normal turns. Synthetic practice /
 * feedback action text is not informative, so those modes ground from the
 * Project goal (practice) or problem statement + attempt response (feedback).
 * The Project goal is never mixed into ordinary learner messages, so unrelated
 * turns stay ungrounded.
 */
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
}> {
  const { learning, session, selection, projectId, query, body, required = false } = input
  if (projectId === undefined) return {}
  if (body.grounding === 'general-help') {
    return { grounding: { kind: 'general-help', sources: [] } }
  }

  const passages = learning.sources.passages(projectId)
  if (!required && (passages === undefined || passages.length === 0)) return {}

  // Withhold solution passages for unfinished (active/left) Project problems.
  const excludeIds = new Set(learning.withheldSolutionPassageIds(projectId))
  const excerpts = selectGroundingExcerpts(passages ?? [], query, undefined, { excludeIds })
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

/** True when prior source-grounded assistant text must not leave the machine. */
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
  // Conservative: any unfinished solution-passage withhold strips prior grounded replies.
  if (learning.withheldSolutionPassageIds(projectId).length > 0) return true
  const accounts = await session.listAccounts()
  const selected = accounts.find(
    (account) => account.provider === selection.provider && account.key === selection.account,
  )
  if (selected?.groundingEligible !== true) return true
  return !learning.grounding.isConfirmed(projectId, selection.provider, selection.account)
}

/** Provider-bound history only — never mutates store or GET /chats detail. */
function projectProviderHistory(
  messages: readonly ChatMessage[],
  omitGrounded: boolean,
): readonly ChatMessage[] {
  if (!omitGrounded) return messages
  return messages.filter(
    (message) => message.role !== 'assistant' || message.grounding?.kind !== 'grounded',
  )
}

/** Lexical query for grounding: synthetic actions need goal/problem text. */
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
): Promise<PreparedChat | Response> {
  const chatId = body.chatId
  if (!learning.hasChat(chatId)) {
    return c.json({ error: `unknown chat: ${chatId}` }, 404)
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
  const detail = learning.readChat(chatId, { forProvider: true })
  if (detail === undefined) {
    return c.json({ error: `unknown chat: ${chatId}` }, 404)
  }

  const modeResult = resolveMode(c, learning, body, detail.chat)
  if (modeResult instanceof Response) {
    return modeResult
  }

  const teaching = learning.teachingState(chatId)
  const practice = learning.readPractice(chatId)
  const project =
    detail.chat.projectId !== undefined
      ? (learning.readProject(detail.chat.projectId) ?? null)
      : null
  const practiceSkipped = learning.practiceSkipped(chatId)

  // Feedback may target a historical problem; prefer that statement for query.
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
  // A Project revision must not pick up sources outside its Focus evidence.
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
          required: sourceBackedFeedback,
        })
  const omitGrounded =
    projectChallenge ||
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

  const systemPrompt = buildTeachingSystemPrompt({
    mode: modeResult.mode,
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

  const history: ChatMessage[] = [
    ...projectProviderHistory(detail.messages, omitGrounded),
    { role: 'user', text: modeResult.userText, createdAt: Date.now() },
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
    expectedAttemptId: modeResult.expectedAttemptId,
    problemId: modeResult.problemId,
    ...(includeDiscussion && modeResult.mode === 'normal' ? { allowFocusRevise: true } : {}),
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
/**
 * Builds the chat route handlers with their dependencies injected.
 *
 * @returns chat CRUD + practice + POST /chat handler tuples. Keys
 *   `practice` (GET) and `practiceAction` (POST) are mounted by the
 *   composition root at `/chats/:chatId/practice` and
 *   `/chats/:chatId/practice/:problemId`.
 */
function createChatHandlers(session: AgentSession, learning: LearningStore) {
  // One streaming turn per chat: a second concurrent POST /chat for the same
  // id would assemble stale history or interleave commits. Practice actions
  // share the same guard so Focus cannot race an in-flight turn.
  const inflight = new Set<string>()

  return {
    list: factory.createHandlers((c) => {
      const payload = checked(ChatListResponse, { chats: learning.listChats() })
      return c.json(payload)
    }),

    create: factory.createHandlers((c) => {
      // Standalone only here; Project chats use POST /projects/:id/chats.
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

        // Lifecycle: save-draft / accept|decline-hint / solution-seen / skip and
        // the classic leave/resume/reveal/submit transitions are enforced in the
        // store. Unknown problem → 404; wrong status or stale hint id → 409.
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
          const prepared = await resolveTurn(c, session, learning, body)
          if (prepared instanceof Response) {
            inflight.delete(chatId)
            return prepared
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
                systemPrompt: prepared.systemPrompt,
                expectedAttemptId: prepared.expectedAttemptId,
                problemId: prepared.problemId,
                allowFocusRevise: prepared.allowFocusRevise,
                ...(prepared.grounding !== undefined ? { grounding: prepared.grounding } : {}),
                ...(prepared.offeredPassageIds !== undefined
                  ? { offeredPassageIds: prepared.offeredPassageIds }
                  : {}),
              }
              await streamChat(ctx)
            } catch (error) {
              const message = error instanceof Error ? error.message : String(error)
              // Never forward raw provider/tool dumps on structured modes.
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
