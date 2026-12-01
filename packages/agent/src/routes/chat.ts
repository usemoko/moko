import type { Api, Credential, Model } from '@earendil-works/pi-ai'
import { arktypeValidator } from '@hono/arktype-validator'
import type { ChatMessage } from '@moko/agent-contract'
import { ChatRequest } from '@moko/agent-contract'
import type { Context } from 'hono'
import { streamSSE } from 'hono/streaming'

import type { ActiveModelSelection, AgentSession } from '../session.js'
import { streamChat, writeError } from './chat/turn.js'
import type { TurnContext } from './chat/turn.js'
import { factory, failOnInvalid, normalizeJsonBody } from './shared.js'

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
 * The request body is validated by the shared contract's {@link ChatRequest}
 * schema at the route boundary (spec #22 ticket #31): malformed bodies fail
 * with a 400 carrying arktype's message. The message shapes themselves
 * (attribution both-or-narrowed) live in the contract, not here.
 *
 * SSE events:
 *   delta   {text}     — one assistant text delta
 *   done    {text, provider, account, model} — terminal; the full reply
 *            text plus the attribution of the selection that produced it
 *   error   {message}  — terminal; the turn failed
 *
 * Auth: no provider account → 401 JSON; accounts but no selection → 409.
 * An OAuth credential rejected mid-turn (401: expired/revoked access token)
 * → force a refresh-token rotation through the credential store and retry
 * the turn once. An API-key credential rejected mid-turn has no refresh
 * path: the provider's own error is surfaced as-is. The turn cycle itself
 * lives in `chat/turn.ts`.
 */

/** A validated chat request: the turn inputs the SSE stream closes over. */
interface PreparedChat {
  history: ChatMessage[]
  model: Model<Api>
  selection: ActiveModelSelection
  accountRowId: number
  /** The prepared credential: its type gates 401 refresh-and-retry. */
  credential: Credential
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
  return {
    history,
    model,
    selection,
    accountRowId: preparation.accountRowId,
    credential: preparation.credential,
  }
}

/**
 * Builds the chat route handlers with their dependencies injected. Called
 * once by the composition root with the shared services; the returned
 * handler tuple closes over the session, so no module-level state is
 * needed. The first tuple element validates the request against the shared
 * contract; the handler only ever sees a {@link ChatRequest}.
 *
 * @param {AgentSession} session - the credential session.
 * @returns the chat route handler tuple for POST /chat.
 */
function createChatHandlers(session: AgentSession) {
  return {
    chat: factory.createHandlers(
      normalizeJsonBody,
      arktypeValidator('json', ChatRequest, failOnInvalid),
      async (c) => {
        const prepared = await resolveTurn(c, session, c.req.valid('json').messages)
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
      },
    ),
  }
}

export { createChatHandlers }
