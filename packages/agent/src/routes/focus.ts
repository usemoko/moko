import { arktypeValidator } from '@hono/arktype-validator'
import { ChatIdParams, ProjectIdParams } from '@moko/agent-contract'
import type { Project } from '@moko/agent-contract'
import {
  FocusAttemptInspectResponse,
  FocusAttemptParams,
  FocusResponse,
  ProjectFocusResponse,
} from '@moko/agent-contract/focus'
import type { LearningStore } from '@moko/learning'
import type { Context } from 'hono'
import { streamSSE } from 'hono/streaming'

import { reusedAttemptConfirmation } from '../grounding/reuse.js'
import type { AgentSession } from '../session.js'
import { streamChat, writeError } from './chat/turn.js'
import type { TurnContext } from './chat/turn.js'
import { checked, factory, failOnInvalid } from './shared.js'

/**
 * Focus HTTP surface:
 *   Standalone (#90, #91)
 *     GET  /chats/:chatId/focus
 *     POST /chats/:chatId/focus/refresh
 *     GET  /chats/:chatId/focus/attempts/:attemptId inspect projection
 *   Project (#93) — additive; chat routes stay Standalone-only
 *     GET  /projects/:projectId/focus
 *     GET  /projects/:projectId/focus/attempts/:attemptId inspect projection
 *     POST /projects/:projectId/focus/refresh
 */

const FOCUS_SYSTEM_PROMPT = [
  'You are Moko producing a Standalone Focus recap as JSON only.',
  'Use the evidence JSON in the user message.',
  'Respond with a single JSON object: {"claims":[{"text":string,"attemptIds":string[],"uncertain"?:boolean}],"nextStep":{"kind":string,"text":string}|null}.',
  'Every claim must cite at least one attemptId from the evidence attempts list.',
  'Set uncertain true only when the cited evidence is ambiguous; never invent unsupported claims.',
  'nextStep.kind must equal requiredNextStepKind from the evidence; nextStep must be null when requiredNextStepKind is null.',
  'Never produce mastery levels, percentages, review-due state, or persistent misconception labels.',
  'Label learner self-reports as self-assessment; never treat them as proof of competence.',
  'Do not call tools. Do not write markdown fences. Do not append chat prose.',
].join(' ')

const PROJECT_FOCUS_SYSTEM_PROMPT = [
  'You are Moko producing a Project Focus recap as JSON only.',
  'Use only the evidence JSON in the user message.',
  'Respond with a single JSON object: {"claims":[{"text":string,"attemptIds":string[],"work":"independent"|"assisted","role":"progress"|"groundwork"|"uncertainty","uncertain"?:boolean}],"nextStep":{"kind":string,"text":string}|null}.',
  'Every claim must cite attemptIds from attempts or reuseAttempts, with work matching their original classification.',
  'role progress = direct evidence for the current goal; groundwork = relevant earlier work; uncertainty = comparable conflicting evidence (never resolve by recency).',
  'Reassess all attempts against the current goal after a goal change.',
  'Path steps are optional suggestions only — never gates or prerequisites the learner must complete.',
  'nextStep.kind must equal requiredNextStepKind; nextStep must be null when requiredNextStepKind is null.',
  'Never produce mastery levels, percentages, review-due state, or persistent misconception labels.',
  'Reused attempts count as progress only when directGoal is true and the problem directly tested the current goal.',
  'Do not call tools. Do not write markdown fences. Do not append chat prose.',
].join(' ')

const FOCUS_USER_TEXT = 'Return the Focus recap JSON for the evidence below.'
const ProjectAttemptParams = ProjectIdParams.merge(FocusAttemptParams.pick('attemptId'))

/**
 * @param {{ projectId?: string }} chat - chat summary
 * @returns {boolean} whether the chat is Standalone
 */
function isStandaloneChat(chat: { projectId?: string }): boolean {
  return chat.projectId === undefined
}

/**
 * @param {Context} c - hono context
 * @param {LearningStore} learning - store
 * @param {string} chatId - chat id
 * @returns {Response | undefined} error response when chat is unusable
 */
function focusChatGuard(c: Context, learning: LearningStore, chatId: string): Response | undefined {
  if (!learning.hasChat(chatId)) {
    return c.json({ error: `unknown chat: ${chatId}` }, 404)
  }
  const detail = learning.readChat(chatId)
  if (detail === undefined) {
    return c.json({ error: `unknown chat: ${chatId}` }, 404)
  }
  if (!isStandaloneChat(detail.chat)) {
    return c.json({ error: 'Focus is only available in Standalone chats' }, 409)
  }
}

/**
 * @param {Context} c - hono
 * @param {LearningStore} learning - store
 * @param {string} projectId - project id
 * @returns {Response | undefined} error when project missing
 */
function focusProjectGuard(
  c: Context,
  learning: LearningStore,
  projectId: string,
): Response | undefined {
  if (learning.readProject(projectId) === undefined) {
    return c.json({ error: `unknown project: ${projectId}` }, 404)
  }
}

/**
 * Offline Focus read for one chat.
 *
 * @param {Context} c - hono context
 * @param {LearningStore} learning - learning store
 * @param {string} chatId - chat id
 * @returns {Response} JSON FocusResponse or error
 */
function readFocusRecap(c: Context, learning: LearningStore, chatId: string): Response {
  const blocked = focusChatGuard(c, learning, chatId)
  if (blocked !== undefined) {
    return blocked
  }
  const payload = learning.focus.read(chatId)
  if (payload === undefined) {
    return c.json({ error: `unknown chat: ${chatId}` }, 404)
  }
  return c.json(checked(FocusResponse, payload), 200)
}

/**
 * Offline Project Focus read.
 *
 * @param {Context} c - hono
 * @param {LearningStore} learning - store
 * @param {string} projectId - project id
 * @returns {Response} JSON ProjectFocusResponse or error
 */
function readProjectFocusRecap(c: Context, learning: LearningStore, projectId: string): Response {
  const blocked = focusProjectGuard(c, learning, projectId)
  if (blocked !== undefined) {
    return blocked
  }
  const payload = learning.focus.readProject(projectId)
  if (payload === undefined) {
    return c.json({ error: `unknown project: ${projectId}` }, 404)
  }
  return c.json(checked(ProjectFocusResponse, payload), 200)
}

/**
 * Inspect one cited attempt in place (shared projection).
 */
function inspectFocusAttempt(
  c: Context,
  learning: LearningStore,
  chatId: string,
  attemptId: string,
): Response {
  const blocked = focusChatGuard(c, learning, chatId)
  if (blocked !== undefined) {
    return blocked
  }
  const attempt = learning.focus.inspectAttempt(chatId, attemptId)
  if (attempt === undefined) {
    return c.json({ error: `unknown attempt: ${attemptId}` }, 404)
  }
  return c.json(checked(FocusAttemptInspectResponse, { attempt }), 200)
}

interface PreparedRefresh {
  model: TurnContext['model']
  selection: TurnContext['selection']
  accountRowId: number
  credential: TurnContext['credential']
}

/**
 * Resolve provider selection for a Focus refresh turn.
 *
 * @param {Context} c - hono context
 * @param {AgentSession} session - auth session
 * @returns {Promise<PreparedRefresh | Response>} prep or error response
 */
async function prepareFocusRefresh(
  c: Context,
  session: AgentSession,
): Promise<PreparedRefresh | Response> {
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
  return {
    model: preparation.model,
    selection: preparation.selection,
    accountRowId: preparation.accountRowId,
    credential: preparation.credential,
  }
}

/**
 * @param {object} input - guard args
 * @returns {{ evidence: string } | Response} evidence or error
 */
function guardFocusRefresh(input: {
  c: Context
  learning: LearningStore
  chatId: string
  inflight: Set<string>
}): { evidence: string } | Response {
  const { c, learning, chatId, inflight } = input
  const blocked = focusChatGuard(c, learning, chatId)
  if (blocked !== undefined) {
    return blocked
  }
  if (inflight.has(chatId)) {
    return c.json({ error: 'a turn is already in progress for this chat' }, 409)
  }
  const evidence = learning.focus.modelInput(chatId)
  if (evidence === undefined) {
    return c.json({ error: `unknown chat: ${chatId}` }, 404)
  }
  return { evidence }
}

/**
 * @param {object} input - project refresh guard
 * @returns {Project | Response} live project or error
 */
function guardProjectFocusRefresh(input: {
  c: Context
  learning: LearningStore
  projectId: string
  inflight: Set<string>
}): Project | Response {
  const { c, learning, projectId, inflight } = input
  const project = learning.readProject(projectId)
  if (project === undefined) {
    return c.json({ error: `unknown project: ${projectId}` }, 404)
  }
  if (inflight.has(`project:${projectId}`)) {
    return c.json({ error: 'a turn is already in progress for this project' }, 409)
  }
  return project
}

/**
 * @param {object} args - turn context pieces
 * @returns {TurnContext} streamChat context
 */
function buildFocusTurnContext(args: {
  stream: TurnContext['stream']
  session: AgentSession
  prepared: PreparedRefresh
  evidence: string
  systemPrompt: string
  persist: (reply: {
    text: string
    provider: string
    account: string
    model: string
  }) => string | undefined
}): TurnContext {
  const { stream, session, prepared, evidence, systemPrompt, persist } = args
  return {
    stream,
    session,
    model: prepared.model,
    selection: prepared.selection,
    accountRowId: prepared.accountRowId,
    credential: prepared.credential,
    history: [
      {
        role: 'user',
        text: `${FOCUS_USER_TEXT}\n\n${evidence}`,
        createdAt: Date.now(),
      },
    ],
    committed: 0,
    persistCompletedTurn: (reply) =>
      persist({
        text: reply.text,
        provider: reply.provider,
        account: reply.account,
        model: reply.model,
      }),
    mode: 'normal',
    systemPrompt,
  }
}

/**
 * Stream one Focus refresh turn without appending chat messages.
 *
 * @param {object} args - refresh stream args
 * @returns {Response} SSE response
 */
function streamFocusRefresh(args: {
  c: Context
  inflightKey: string
  evidence: string
  prepared: PreparedRefresh
  session: AgentSession
  inflight: Set<string>
  systemPrompt: string
  persist: (reply: {
    text: string
    provider: string
    account: string
    model: string
  }) => string | undefined
}): Response {
  const { c, inflightKey, evidence, prepared, session, inflight, systemPrompt, persist } = args
  inflight.add(inflightKey)
  try {
    return streamSSE(c, async (stream) => {
      try {
        await streamChat(
          buildFocusTurnContext({
            stream,
            session,
            prepared,
            evidence,
            systemPrompt,
            persist,
          }),
        )
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        await writeError(stream, message)
      } finally {
        inflight.delete(inflightKey)
        stream.close()
      }
    })
  } catch (error) {
    inflight.delete(inflightKey)
    throw error
  }
}

/**
 * Builds Focus route handlers over session + learning.focus.
 *
 * @param {AgentSession} session - auth session
 * @param {LearningStore} learning - learning store
 * @returns {object} Focus read + refresh handler tuples (chat + project)
 */
function createFocusHandlers(session: AgentSession, learning: LearningStore) {
  const inflight = new Set<string>()
  return {
    read: factory.createHandlers(arktypeValidator('param', ChatIdParams, failOnInvalid), (c) => {
      const { chatId } = c.req.valid('param')
      return readFocusRecap(c, learning, chatId)
    }),
    inspect: factory.createHandlers(
      arktypeValidator('param', FocusAttemptParams, failOnInvalid),
      (c) => {
        const { chatId, attemptId } = c.req.valid('param')
        return inspectFocusAttempt(c, learning, chatId, attemptId)
      },
    ),
    refresh: factory.createHandlers(
      arktypeValidator('param', ChatIdParams, failOnInvalid),
      async (c) => {
        const { chatId } = c.req.valid('param')
        const prepared = await prepareFocusRefresh(c, session)
        if (prepared instanceof Response) {
          return prepared
        }
        const guarded = guardFocusRefresh({ c, learning, chatId, inflight })
        if (guarded instanceof Response) {
          return guarded
        }
        return streamFocusRefresh({
          c,
          inflightKey: chatId,
          evidence: guarded.evidence,
          prepared,
          session,
          inflight,
          systemPrompt: FOCUS_SYSTEM_PROMPT,
          persist: (reply) =>
            learning.focus.saveModelOutput(chatId, reply.text, {
              provider: reply.provider,
              account: reply.account,
              model: reply.model,
            }),
        })
      },
    ),
    readProject: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      (c) => {
        const { projectId } = c.req.valid('param')
        return readProjectFocusRecap(c, learning, projectId)
      },
    ),
    inspectProject: factory.createHandlers(
      arktypeValidator('param', ProjectAttemptParams, failOnInvalid),
      (c) => {
        const { projectId, attemptId } = c.req.valid('param')
        const blocked = focusProjectGuard(c, learning, projectId)
        if (blocked !== undefined) return blocked
        const attempt = learning.focus.inspectProjectAttempt(projectId, attemptId)
        if (attempt === undefined) return c.json({ error: `unknown attempt: ${attemptId}` }, 404)
        return c.json(checked(FocusAttemptInspectResponse, { attempt }), 200)
      },
    ),
    refreshProject: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      async (c) => {
        const { projectId } = c.req.valid('param')
        // Resolve account/model before reading evidence so a long prepare
        // cannot widen the window before the goal snapshot is taken.
        const prepared = await prepareFocusRefresh(c, session)
        if (prepared instanceof Response) {
          return prepared
        }
        const project = guardProjectFocusRefresh({ c, learning, projectId, inflight })
        if (project instanceof Response) return project
        const attempts = learning.reuse.select(projectId, project.goal)
        const { provider, account } = prepared.selection
        if (attempts.length > 0 && !learning.reuse.isConfirmed(projectId, provider, account)) {
          const payload = await reusedAttemptConfirmation(
            session,
            prepared.selection,
            projectId,
            attempts,
          )
          return streamSSE(c, async (stream) => {
            await stream.writeSSE({ event: 'confirmation-required', data: JSON.stringify(payload) })
          })
        }
        const snapshot = learning.focus.modelInputProject(projectId, attempts)
        if (snapshot === undefined) return c.json({ error: `unknown project: ${projectId}` }, 404)
        return streamFocusRefresh({
          c,
          inflightKey: `project:${projectId}`,
          evidence: snapshot.evidence,
          prepared,
          session,
          inflight,
          systemPrompt: PROJECT_FOCUS_SYSTEM_PROMPT,
          persist: (reply) =>
            learning.focus.saveProjectModelOutput(
              projectId,
              reply.text,
              {
                provider: reply.provider,
                account: reply.account,
                model: reply.model,
              },
              snapshot,
            ),
        })
      },
    ),
  }
}

export { createFocusHandlers }
