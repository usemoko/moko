import type { Api, Credential, Model } from '@earendil-works/pi-ai'
import { arktypeValidator } from '@hono/arktype-validator'
import type { ChatMessage } from '@moko/agent-contract'
import {
  ChatDetail,
  ChatIdParams,
  ChatListResponse,
  ChatRequest,
  ChatSummary,
} from '@moko/agent-contract'
import type { LearningStore } from '@moko/learning'
import type { Context } from 'hono'
import { streamSSE } from 'hono/streaming'

import type { ActiveModelSelection, AgentSession } from '../session.js'
import { streamChat, writeError } from './chat/turn.js'
import type { TurnContext } from './chat/turn.js'
import { checked, factory, failOnInvalid, noContent, normalizeJsonBody } from './shared.js'

/**
 * Chat HTTP surface for the gui (spec #85).
 *
 * The sidecar owns conversation state in the learning store. CRUD:
 *   GET    /chats           list Standalone chat summaries
 *   POST   /chats           create an empty chat (201 ChatSummary)
 *   GET    /chats/:chatId   chat detail + messages (404 when missing)
 *   DELETE /chats/:chatId   remove chat + messages (204 / 404)
 *
 * `POST /chat` accepts `{ chatId, text }`, loads prior turns from the store,
 * streams the model's reply over SSE, and on success commits the user +
 * assistant pair atomically *before* the terminal `done` frame. Failed turns
 * leave no phantom rows. One in-flight turn is allowed per chat so a second
 * request cannot race history assembly or ordering. Deleting a chat mid-stream
 * makes commit return false: the runner emits a terminal error, not `done`.
 *
 * SSE events (unchanged):
 *   delta   {text}
 *   done    {text, provider, account, model}
 *   error   {message}
 *
 * Auth: no provider account → 401 JSON; accounts but no selection → 409;
 * SIWC catalog temporarily unreachable → 502 JSON. Missing chat → 404. An
 * OAuth 401 mid-turn still force-refreshes and retries once; API-key 401s
 * surface as-is.
 */

/** A validated chat request: the turn inputs the SSE stream closes over. */
interface PreparedChat {
  history: ChatMessage[]
  model: Model<Api>
  selection: ActiveModelSelection
  accountRowId: number
  /** The prepared credential: its type gates 401 refresh-and-retry. */
  credential: Credential
  /** Route-wired store commit; false when the chat was deleted before save. */
  persistCompletedTurn: TurnContext['persistCompletedTurn']
}

// Check the chat before preparing auth, then load history only if both are
// still usable. A deletion during auth refresh must not reach the provider.
async function resolveTurn(
  c: Context,
  session: AgentSession,
  learning: LearningStore,
  chatId: string,
  userText: string,
): Promise<PreparedChat | Response> {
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
  const detail = learning.readChat(chatId)
  if (detail === undefined) {
    return c.json({ error: `unknown chat: ${chatId}` }, 404)
  }

  // History for the agent: stored turns plus this request's user text in
  // memory only. Persistence waits for a successful terminal reply.
  const history: ChatMessage[] = [
    ...detail.messages,
    { role: 'user', text: userText, createdAt: Date.now() },
  ]

  return {
    history,
    model: preparation.model,
    selection: preparation.selection,
    accountRowId: preparation.accountRowId,
    credential: preparation.credential,
    persistCompletedTurn: (reply) => learning.commitTurn(chatId, userText, reply),
  }
}

/**
 * Builds the chat route handlers with their dependencies injected. Called
 * once by the composition root with the shared services; the returned
 * handler tuples close over the session and learning store, so no
 * module-level state is needed beyond the per-process in-flight set.
 *
 * @param {AgentSession} session - the credential session.
 * @param {LearningStore} learning - the sidecar-owned chat store.
 * @returns the chat CRUD + POST /chat handler tuples.
 */
function createChatHandlers(session: AgentSession, learning: LearningStore) {
  // One streaming turn per chat: a second concurrent POST /chat for the same
  // id would assemble stale history or interleave commits.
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
      // In-flight turn for this id, if any, will see commitTurn return false
      // and emit a terminal error instead of done (no resurrection).
      return noContent()
    }),

    chat: factory.createHandlers(
      normalizeJsonBody,
      arktypeValidator('json', ChatRequest, failOnInvalid),
      async (c) => {
        const { chatId, text } = c.req.valid('json')
        // Reserve before any await so a twin request cannot pass the guard.
        if (inflight.has(chatId)) {
          return c.json({ error: 'a turn is already in progress for this chat' }, 409)
        }
        inflight.add(chatId)

        try {
          const prepared = await resolveTurn(c, session, learning, chatId, text)
          if (prepared instanceof Response) {
            inflight.delete(chatId)
            return prepared
          }

          return streamSSE(c, async (stream) => {
            const ctx: TurnContext = { stream, session, ...prepared, committed: 0 }
            try {
              await streamChat(ctx)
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
      },
    ),
  }
}

export { createChatHandlers }
