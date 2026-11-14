import type { Api, Model } from '@earendil-works/pi-ai'
import type { Context } from 'hono'
import { streamSSE } from 'hono/streaming'

import type { ActiveModelSelection, AgentSession } from '../session.js'
import { streamChat, writeError } from './chat-turn.js'
import type { TurnContext } from './chat-turn.js'

/**
 * Chat HTTP surface for the gui (spec #19, spec #21 ticket #26).
 *
 * `POST /chat` accepts the conversation so far and streams the model's reply
 * over Server-Sent Events. Every turn runs on the *active model selection* —
 * the sidecar-resolved (provider, account, model) triple: no provider or
 * model is hardcoded here. pi-agent-core's Agent runs the turn cycle with
 * the selected model and pi's default system prompt (no custom prompt is
 * set). The gui owns the history: it keeps the conversation in memory and
 * resends it on every turn, so the sidecar holds no chat state (no
 * persistence, no tools).
 *
 * SSE events:
 *   delta   {text}     — one assistant text delta
 *   done    {text, provider, account, model} — terminal; the full reply
 *            text plus the attribution of the selection that produced it
 *   error   {message}  — terminal; the turn failed
 *
 * Auth: no provider account → 401 JSON; accounts but no selection → 409.
 * Anthropic answering 401 mid-turn (expired access token) → force a
 * refresh-token rotation through the credential store and retry the turn
 * once (any provider's 401 is handled the same way). The turn cycle itself
 * lives in `chat-turn.ts`.
 */

/** One caller-supplied conversation message. */
interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  /**
   * Assistant messages may carry the attribution of the turn that produced
   * them ({@link ActiveModelSelection} fields); the sidecar rebuilds the
   * provider-side history faithfully from it. Absent fields fall back to
   * the current turn's selection.
   */
  provider?: string
  model?: string
}

/** A validated chat request: the turn inputs the SSE stream closes over. */
interface PreparedChat {
  history: ChatMessage[]
  model: Model<Api>
  selection: ActiveModelSelection
  accountRowId: number
}

async function readJsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json()
  } catch {
    return undefined
  }
}

function isChatMessage(value: unknown): value is ChatMessage {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const candidate = value as Record<string, unknown>
  if (
    (candidate.role !== 'user' && candidate.role !== 'assistant') ||
    typeof candidate.content !== 'string'
  ) {
    return false
  }
  // Attribution is all-or-nothing: provider and model ride together.
  return (
    (candidate.provider === undefined && candidate.model === undefined) ||
    (typeof candidate.provider === 'string' && typeof candidate.model === 'string')
  )
}

function parseChatBody(body: unknown): ChatMessage[] | undefined {
  if (typeof body !== 'object' || body === null) {
    return undefined
  }
  const { messages } = body as Record<string, unknown>
  if (!Array.isArray(messages) || messages.length === 0) {
    return undefined
  }
  const valid = messages.every((item) => isChatMessage(item))
  return valid ? (messages as ChatMessage[]) : undefined
}

// Resolves the turn's credential injection: the selected account's
// credential moves from the credential store into pi-ai's single slot here
// (transparent refresh included). Returns the error Response when the
// selection is not usable.
async function resolveTurn(
  c: Context,
  session: AgentSession,
  history: ChatMessage[],
): Promise<PreparedChat | Response> {
  const preparation = await session.prepareTurn()
  if (preparation.status === 'no-account') {
    return c.json({ error: 'sign in before chatting' }, 401)
  }
  if (preparation.status === 'no-selection') {
    return c.json({ error: 'select a model before chatting' }, 409)
  }
  const { selection } = preparation
  const model = session.models.getModel(selection.provider, selection.model)
  if (!model) {
    return c.json({ error: `model ${selection.provider}/${selection.model} is unavailable` }, 500)
  }
  return { history, model, selection, accountRowId: preparation.accountRowId }
}

async function prepareChat(c: Context, session: AgentSession): Promise<PreparedChat | Response> {
  const history = parseChatBody(await readJsonBody(c))
  if (!history) {
    return c.json({ error: 'expected {messages: [{role: "user"|"assistant", content}]}' }, 400)
  }
  return resolveTurn(c, session, history)
}

async function chatHandler(c: Context, session: AgentSession): Promise<Response> {
  const prepared = await prepareChat(c, session)
  if (prepared instanceof Response) {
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
      stream.close()
    }
  })
}

interface ChatHandlers {
  chat: (c: Context) => Promise<Response>
}

/**
 * Builds the chat route handlers with their dependencies injected. Called
 * once by the composition root with the shared services; the returned
 * handler closes over the session, so no module-level state is needed.
 *
 * @param {AgentSession} session - the credential session.
 * @returns {ChatHandlers} the chat route handlers.
 */
function createChatHandlers(session: AgentSession): ChatHandlers {
  return { chat: (c) => chatHandler(c, session) }
}

export { createChatHandlers }
export type { ChatHandlers }
export type { ChatMessage }
