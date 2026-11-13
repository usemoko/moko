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
 * over Server-Sent Events. The gui owns the history: it keeps the
 * conversation in memory and resends it on every turn, so the sidecar holds
 * no chat state (no persistence, no tools, fixed model, stock system prompt).
 *
 * SSE events:
 *   delta   {text}     — one assistant text delta
 *   done    {text}     — terminal; the full reply text
 *   error   {message}  — terminal; the turn failed
 *
 * Auth: no credential → 401 JSON. Anthropic answering 401 mid-turn (expired
 * access token) → force a refresh-token rotation and retry the turn once;
 * the rotated credential reaches the gui on the /auth/rotations stream.
 */

const PROVIDER = 'anthropic'
const CHAT_MODEL = 'claude-sonnet-5-5'
const CHAT_SYSTEM_PROMPT = 'You are a helpful assistant.'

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

async function finishErrorTurn(ctx: TurnContext, message: string): Promise<void> {
  await writeError(ctx.stream, message)
}

/**
 * Runs one streaming turn, forwarding text deltas.
 *
 * @param {TurnContext} ctx - the turn context (mutated: `committed`).
 * @returns {Promise<TurnResult>} how the turn ended.
 */
async function runTurn(ctx: TurnContext): Promise<TurnResult> {
  const events = ctx.session.models.streamSimple(ctx.model, {
    systemPrompt: CHAT_SYSTEM_PROMPT,
    messages: ctx.history.map((message) => toPiMessage(message)),
  })
  let text = ''
  for await (const event of events) {
    if (event.type === 'text_delta') {
      // oxlint-disable-next-line no-await-in-loop -- deltas must be forwarded strictly in stream order
      text = await emitDelta(ctx, text, event.delta)
    } else if (event.type === 'done') {
      return { outcome: 'done', text }
    } else if (event.type === 'error') {
      const message = event.error.errorMessage ?? 'unknown error'
      return isAuthFailure(message) ? { outcome: 'auth-expired' } : { outcome: 'error', message }
    }
  }
  return { outcome: 'error', message: 'stream ended without a terminal event' }
}

// Force a rotation after an auth failure; the rotated credential is
// forwarded to the gui on the /auth/rotations stream by the session layer.
async function refreshAfterAuthFailure(ctx: TurnContext): Promise<boolean> {
  try {
    await ctx.session.forceRefresh()
    return true
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await finishErrorTurn(ctx, `Claude credential refresh failed: ${message}`)
    return false
  }
}

async function retryOnce(ctx: TurnContext): Promise<void> {
  const retry = await runTurn(ctx)
  if (retry.outcome === 'done') {
    await writeDone(ctx, retry.text)
  } else if (retry.outcome === 'auth-expired') {
    await finishErrorTurn(ctx, 'Claude credential is still rejected after refresh')
  } else {
    await finishErrorTurn(ctx, retry.message)
  }
}

async function streamChat(ctx: TurnContext): Promise<void> {
  const first = await runTurn(ctx)
  if (first.outcome === 'done') {
    await writeDone(ctx, first.text)
  } else if (first.outcome === 'error') {
    await finishErrorTurn(ctx, first.message)
  } else if (await refreshAfterAuthFailure(ctx)) {
    await retryOnce(ctx)
  }
}

async function chatHandler(c: Context, session: AgentSession): Promise<Response> {
  const history = parseChatBody(await readJsonBody(c))
  if (!history) {
    return c.json({ error: 'expected {messages: [{role: "user"|"assistant", content}]}' }, 400)
  }
  if (!(await session.hasCredential())) {
    return c.json({ error: 'sign in to Claude before chatting' }, 401)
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
