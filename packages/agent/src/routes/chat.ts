import { Agent } from '@earendil-works/pi-agent-core'
import type { AgentMessage } from '@earendil-works/pi-agent-core'
import type { Message, Model } from '@earendil-works/pi-ai'
import type { Context } from 'hono'
import type { SSEStreamingApi } from 'hono/streaming'
import { streamSSE } from 'hono/streaming'

import type { AgentApp } from '../index.js'
import type { AgentSession } from '../session.js'

/**
 * Chat HTTP surface for the gui (spec #19).
 *
 * `POST /chat` accepts the conversation so far and streams the model's reply
 * over Server-Sent Events. pi-agent-core's Agent runs the turn cycle with a
 * fixed model and pi's default system prompt (no custom prompt is set). The
 * gui owns the history: it keeps the conversation in memory and resends it on
 * every turn, so the sidecar holds no chat state (no persistence, no tools).
 *
 * SSE events:
 *   delta   {text}     — one assistant text delta
 *   done    {text}     — terminal; the full reply text
 *   error   {message}  — terminal; the turn failed
 *
 * Auth: no provider account → 401 JSON. Anthropic answering 401 mid-turn
 * (expired access token) → force a refresh-token rotation through the
 * credential store and retry the turn once.
 */

const PROVIDER = 'anthropic'
const CHAT_MODEL = 'claude-sonnet-5-5'

/** One caller-supplied conversation message. */
interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

/** Everything one streaming turn needs, threaded through the helpers. */
interface TurnContext {
  stream: SSEStreamingApi
  session: AgentSession
  model: Model<string>
  history: ChatMessage[]
  /** Assistant text already emitted to the client (across attempts). */
  committed: number
}

type TurnResult =
  | { outcome: 'done'; text: string }
  | { outcome: 'auth-expired' }
  | { outcome: 'error'; message: string }

function isChatMessage(value: unknown): value is ChatMessage {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const candidate = value as Record<string, unknown>
  return (
    (candidate.role === 'user' || candidate.role === 'assistant') &&
    typeof candidate.content === 'string'
  )
}

async function readJsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json()
  } catch {
    return undefined
  }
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

function toPiMessage(message: ChatMessage): Message {
  if (message.role === 'user') {
    return { role: 'user', content: message.content, timestamp: Date.now() }
  }
  return {
    role: 'assistant',
    content: [{ type: 'text', text: message.content }],
    api: 'anthropic-messages',
    provider: PROVIDER,
    model: CHAT_MODEL,
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: 'stop',
    timestamp: Date.now(),
  }
}

// pi never retries 401s; the SDK surfaces them as an error whose message
// carries the status ("401 {...}"), which is the only auth-failure signal
// available at the stream seam.
function isAuthFailure(message: string): boolean {
  return /\b401\b/iu.test(message)
}

async function writeError(stream: SSEStreamingApi, message: string): Promise<void> {
  await stream.writeSSE({ event: 'error', data: JSON.stringify({ message }) })
}

async function writeDone(ctx: TurnContext, text: string): Promise<void> {
  await ctx.stream.writeSSE({ event: 'done', data: JSON.stringify({ text }) })
}

// Forwards one delta, skipping text the client already received before an
// auth failure so a retry never re-sends it.
async function emitDelta(ctx: TurnContext, text: string, delta: string): Promise<string> {
  const full = text + delta
  if (full.length <= ctx.committed) {
    return full
  }
  await ctx.stream.writeSSE({
    event: 'delta',
    data: JSON.stringify({ text: full.slice(ctx.committed) }),
  })
  ctx.committed = full.length
  return full
}

// Maps the terminal assistant message of a turn cycle to the turn result:
// a completed message yields the reply text; an error/aborted stop carries
// the failure (a 401 means the credential was rejected).
function turnOutcome(message: AgentMessage): TurnResult {
  if (message.role !== 'assistant') {
    return { outcome: 'error', message: 'turn ended without an assistant message' }
  }
  if (message.stopReason === 'error' || message.stopReason === 'aborted') {
    const detail = message.errorMessage ?? 'unknown error'
    return isAuthFailure(detail)
      ? { outcome: 'auth-expired' }
      : { outcome: 'error', message: detail }
  }
  const text = message.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('')
  return { outcome: 'done', text }
}

/**
 * Runs one streaming turn, forwarding text deltas.
 *
 * @param {TurnContext} ctx - the turn context (mutated: `committed`).
 * @returns {Promise<TurnResult>} how the turn ended.
 */
async function runTurn(ctx: TurnContext): Promise<TurnResult> {
  let text = ''
  let outcome = undefined as TurnResult | undefined
  // pi-agent-core runs the turn cycle: fixed model, pi's default system
  // prompt (none is set), transcript supplied per request. A fresh agent per
  // attempt keeps the sidecar free of chat state.
  const agent = new Agent({
    initialState: { model: ctx.model },
    streamFn: ctx.session.models.streamSimple.bind(ctx.session.models),
  })
  const unsubscribe = agent.subscribe(async (event) => {
    if (event.type === 'message_update' && event.assistantMessageEvent.type === 'text_delta') {
      text = await emitDelta(ctx, text, event.assistantMessageEvent.delta)
    } else if (event.type === 'turn_end') {
      outcome = turnOutcome(event.message)
    }
  })
  await agent.prompt(ctx.history.map((message) => toPiMessage(message)))
  unsubscribe()
  return outcome ?? { outcome: 'error', message: 'stream ended without a terminal event' }
}

// Force a rotation after an auth failure; the rotated credential is
// persisted into the credential store by the session layer.
async function refreshAfterAuthFailure(ctx: TurnContext): Promise<boolean> {
  try {
    await ctx.session.forceRefresh()
    return true
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await writeError(ctx.stream, `provider credential refresh failed: ${message}`)
    return false
  }
}

async function retryOnce(ctx: TurnContext): Promise<void> {
  const retry = await runTurn(ctx)
  if (retry.outcome === 'done') {
    await writeDone(ctx, retry.text)
  } else if (retry.outcome === 'auth-expired') {
    await writeError(ctx.stream, 'provider credential is still rejected after refresh')
  } else {
    await writeError(ctx.stream, retry.message)
  }
}

async function streamChat(ctx: TurnContext): Promise<void> {
  const first = await runTurn(ctx)
  if (first.outcome === 'done') {
    await writeDone(ctx, first.text)
  } else if (first.outcome === 'error') {
    await writeError(ctx.stream, first.message)
  } else if (await refreshAfterAuthFailure(ctx)) {
    await retryOnce(ctx)
  }
}

async function chatHandler(c: Context, session: AgentSession): Promise<Response> {
  const history = parseChatBody(await readJsonBody(c))
  if (!history) {
    return c.json({ error: 'expected {messages: [{role: "user"|"assistant", content}]}' }, 400)
  }
  // Per-turn credential injection: the active account's credential moves
  // from the credential store into pi-ai's single slot here (transparent
  // refresh included); no account (or a dead one) means the turn cannot run.
  const credential = await session.prepareTurn()
  if (!credential) {
    return c.json({ error: 'sign in before chatting' }, 401)
  }
  const model = session.models.getModel(PROVIDER, CHAT_MODEL)
  if (!model) {
    return c.json({ error: `chat model ${CHAT_MODEL} is unavailable` }, 500)
  }
  return streamSSE(c, async (stream) => {
    const ctx: TurnContext = { stream, session, model, history, committed: 0 }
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

/**
 * Register the chat route on the app.
 *
 * @param {AgentApp} app - the Hono app.
 * @param {AgentSession} session - the credential session.
 * @returns {void}
 */
function registerChatRoutes(app: AgentApp, session: AgentSession): void {
  app.post('/chat', (c) => chatHandler(c, session))
}

export { registerChatRoutes }
