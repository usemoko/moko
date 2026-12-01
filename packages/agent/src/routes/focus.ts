import { arktypeValidator } from '@hono/arktype-validator'
import { ChatIdParams } from '@moko/agent-contract'
import { FocusResponse } from '@moko/agent-contract/focus'
import type { LearningStore } from '@moko/learning'
import type { Context } from 'hono'
import { streamSSE } from 'hono/streaming'

import type { AgentSession } from '../session.js'
import { streamChat, writeError } from './chat/turn.js'
import type { TurnContext } from './chat/turn.js'
import { checked, factory, failOnInvalid } from './shared.js'

/**
 * Standalone Focus HTTP surface (spec #90).
 *
 * GET  /chats/:chatId/focus          offline recap (no provider call)
 * POST /chats/:chatId/focus/refresh  model JSON → saveModelOutput (no chat append)
 */

const FOCUS_SYSTEM_PROMPT = [
  'You are Moko producing a Standalone Focus recap as JSON only.',
  'Use the evidence JSON in the user message.',
  'Respond with a single JSON object: {"claims":[{"text":string,"attemptIds":string[]}],"nextStep":{"kind":string,"text":string}|null}.',
  'Every claim must cite at least one attemptId from the evidence attempts list.',
  'nextStep.kind must equal requiredNextStepKind from the evidence; nextStep must be null when requiredNextStepKind is null.',
  'Never produce mastery levels, percentages, review-due state, or persistent misconception labels.',
  'Label learner self-reports as self-assessment; never treat them as proof of competence.',
  'Do not call tools. Do not write markdown fences. Do not append chat prose.',
].join(' ')

const FOCUS_USER_TEXT = 'Return the Focus recap JSON for the evidence below.'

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
 * @param {object} args - turn context pieces
 * @returns {TurnContext} streamChat context
 */
function buildFocusTurnContext(args: {
  stream: TurnContext['stream']
  session: AgentSession
  prepared: PreparedRefresh
  evidence: string
  chatId: string
  learning: LearningStore
}): TurnContext {
  const { stream, session, prepared, evidence, chatId, learning } = args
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
      learning.focus.saveModelOutput(chatId, reply.text, {
        provider: reply.provider,
        account: reply.account,
        model: reply.model,
      }),
    mode: 'normal',
    systemPrompt: FOCUS_SYSTEM_PROMPT,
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
  chatId: string
  evidence: string
  prepared: PreparedRefresh
  learning: LearningStore
  session: AgentSession
  inflight: Set<string>
}): Response {
  const { c, chatId, evidence, prepared, learning, session, inflight } = args
  inflight.add(chatId)
  try {
    return streamSSE(c, async (stream) => {
      try {
        await streamChat(
          buildFocusTurnContext({ stream, session, prepared, evidence, chatId, learning }),
        )
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        await writeError(stream, message)
      } finally {
        inflight.delete(chatId)
        stream.close()
      }
    })
  } catch (error) {
    inflight.delete(chatId)
    throw error
  }
}

/**
 * Builds Focus route handlers over session + learning.focus.
 *
 * @param {AgentSession} session - auth session
 * @param {LearningStore} learning - learning store
 * @returns {object} Focus read + refresh handler tuples
 */
function createFocusHandlers(session: AgentSession, learning: LearningStore) {
  const inflight = new Set<string>()
  return {
    read: factory.createHandlers(arktypeValidator('param', ChatIdParams, failOnInvalid), (c) => {
      const { chatId } = c.req.valid('param')
      return readFocusRecap(c, learning, chatId)
    }),
    refresh: factory.createHandlers(
      arktypeValidator('param', ChatIdParams, failOnInvalid),
      async (c) => {
        const { chatId } = c.req.valid('param')
        const guarded = guardFocusRefresh({ c, learning, chatId, inflight })
        if (guarded instanceof Response) {
          return guarded
        }
        const prepared = await prepareFocusRefresh(c, session)
        if (prepared instanceof Response) {
          return prepared
        }
        return streamFocusRefresh({
          c,
          chatId,
          evidence: guarded.evidence,
          prepared,
          learning,
          session,
          inflight,
        })
      },
    ),
  }
}

export { createFocusHandlers }
