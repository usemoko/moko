import { Agent } from '@earendil-works/pi-agent-core'
import type { AgentMessage } from '@earendil-works/pi-agent-core'
import type { Api, Credential, Message, Model } from '@earendil-works/pi-ai'
import type { ChatDonePayload, ChatMessage } from '@moko/agent-contract'
import {
  ChatDeltaPayload,
  ChatDonePayload as ChatDoneSchema,
  ChatErrorPayload,
} from '@moko/agent-contract'
import type { SSEStreamingApi } from 'hono/streaming'

import type { ActiveModelSelection, AgentSession } from '../../session.js'
import { checked } from '../shared.js'

/**
 * Host-supplied persistence for a completed reply. Returns false when the
 * host cannot save (e.g. chat deleted mid-stream); the runner then emits a
 * terminal error instead of `done`. The provider loop never imports product
 * storage — the route wires this closure.
 */
type PersistCompletedTurn = (reply: ChatDonePayload) => boolean

/** Everything one streaming turn needs, threaded through the helpers. */
interface TurnContext {
  stream: SSEStreamingApi
  session: AgentSession
  model: Model<Api>
  /** The selection this turn runs on (done-event attribution). */
  selection: ActiveModelSelection
  /** The selected account's store row: the 401-refresh target (OAuth only). */
  accountRowId: number
  /**
   * The prepared credential the turn runs on. Its type gates 401 recovery:
   * only OAuth credentials may force-refresh and retry; an API-key 401 is
   * the provider's final word.
   */
  credential: Credential
  /** Prior store messages plus this turn's user text (in memory only until commit). */
  history: ChatMessage[]
  /** Assistant text already emitted to the client (across attempts). */
  committed: number
  /** Host persistence boundary; false means do not emit successful `done`. */
  persistCompletedTurn: PersistCompletedTurn
}

type TurnResult =
  | { outcome: 'done'; text: string }
  /** The credential was rejected; `message` is the provider's own detail. */
  | { outcome: 'auth-expired'; message: string }
  | { outcome: 'error'; message: string }

function toPiMessage(message: ChatMessage, ctx: TurnContext): Message {
  if (message.role === 'user') {
    return { role: 'user', content: message.text, timestamp: message.createdAt }
  }
  // History attribution: the recorded triple when the store supplied one.
  // The catalog lookup keeps api and canonical model id faithful to the turn
  // that produced the message; SIWC-only slugs fall back to the live model.
  const recorded = ctx.session.models.getModel(message.provider, message.model) ?? ctx.model
  return {
    role: 'assistant',
    content: [{ type: 'text', text: message.text }],
    api: recorded.api,
    provider: recorded.provider,
    model: recorded.id,
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: 'stop',
    timestamp: message.createdAt,
  }
}

// pi never retries 401s; the SDK surfaces them as an error whose message
// carries the status ("401 {...}"), which is the only auth-failure signal
// available at the stream seam.
function isAuthFailure(message: string): boolean {
  return /\b401\b/iu.test(message)
}

async function writeError(stream: SSEStreamingApi, message: string): Promise<void> {
  const payload = checked(ChatErrorPayload, { message })
  await stream.writeSSE({ event: 'error', data: JSON.stringify(payload) })
}

/**
 * Persists via the host callback then emits terminal `done`. Commit runs
 * first so a client that stops at `done` always sees durable history. A
 * false persist (e.g. chat deleted mid-stream) emits a terminal error
 * instead — never a successful `done` without a saved reply.
 */
async function writeDone(ctx: TurnContext, text: string): Promise<void> {
  const { provider, account, model } = ctx.selection
  const payload = checked(ChatDoneSchema, { text, provider, account, model })
  if (!ctx.persistCompletedTurn(payload)) {
    await writeError(ctx.stream, 'Chat was deleted before the reply could be saved.')
    return
  }
  await ctx.stream.writeSSE({
    event: 'done',
    data: JSON.stringify(payload),
  })
}

// Forwards one delta, skipping text the client already received before an
// auth failure so a retry never re-sends it.
async function emitDelta(ctx: TurnContext, text: string, delta: string): Promise<string> {
  const full = text + delta
  if (full.length <= ctx.committed) {
    return full
  }
  const payload = checked(ChatDeltaPayload, { text: full.slice(ctx.committed) })
  await ctx.stream.writeSSE({
    event: 'delta',
    data: JSON.stringify(payload),
  })
  ctx.committed = full.length
  return full
}

// Maps the terminal assistant message of a turn cycle to the turn result:
// a completed message yields the reply text; an error/aborted stop carries
// the failure (a 401 means the credential was rejected — recoverable only
// when the credential is OAuth; the provider's detail is kept either way).
// On the Sign in with ChatGPT route (`siwc`) success is exclusively a
// Responses `response.completed`: pi-ai maps a `response.incomplete`
// terminal to stopReason 'length' (max_output_tokens), which everywhere
// else means a legitimate truncation — here it is a failure, with any
// deltas already sent kept and no done fabricated.
function turnOutcome(message: AgentMessage, siwc: boolean): TurnResult {
  if (message.role !== 'assistant') {
    return { outcome: 'error', message: 'turn ended without an assistant message' }
  }
  if (message.stopReason === 'error' || message.stopReason === 'aborted') {
    const detail = message.errorMessage ?? 'unknown error'
    return isAuthFailure(detail)
      ? { outcome: 'auth-expired', message: detail }
      : { outcome: 'error', message: detail }
  }
  if (siwc && message.stopReason === 'length') {
    return {
      outcome: 'error',
      message:
        'ChatGPT ended the response before completing it (the reply was cut off at the model output limit); please ask again',
    }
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
  // The Sign in with ChatGPT route: the openai provider on an OAuth
  // credential. Only there is a 'length' terminal a failure (see
  // turnOutcome); an API-key openai turn keeps the truncation-as-done
  // behavior, as does every other provider.
  const siwc = ctx.selection.provider === 'openai' && ctx.credential.type === 'oauth'
  // pi-agent-core runs the turn cycle: the selected model, pi's default
  // system prompt (none is set), transcript assembled server-side. A fresh
  // agent per attempt keeps no chat state in the runner. The transport is
  // pinned to SSE: the sidecar is a server process (the Codex WebSocket
  // optimization buys nothing there), and every provider call must stay a
  // plain HTTP request at this seam.
  const agent = new Agent({
    initialState: { model: ctx.model },
    streamFn: (model, context, options) =>
      ctx.session.models.streamSimple(model, context, { ...options, transport: 'sse' }),
  })
  const unsubscribe = agent.subscribe(async (event) => {
    if (event.type === 'message_update' && event.assistantMessageEvent.type === 'text_delta') {
      text = await emitDelta(ctx, text, event.assistantMessageEvent.delta)
    } else if (event.type === 'turn_end') {
      outcome = turnOutcome(event.message, siwc)
    }
  })
  await agent.prompt(ctx.history.map((message) => toPiMessage(message, ctx)))
  unsubscribe()
  return outcome ?? { outcome: 'error', message: 'stream ended without a terminal event' }
}

// Force an OAuth rotation after an auth failure; the rotated credential is
// persisted into the credential store by the session layer. Only OAuth
// credentials reach this: an API-key 401 never attempts a refresh.
async function refreshAfterAuthFailure(ctx: TurnContext): Promise<boolean> {
  try {
    await ctx.session.forceRefresh(ctx.accountRowId)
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
  } else if (ctx.credential.type !== 'oauth') {
    // An API-key credential has no refresh path: surface the provider's own
    // rejection as-is — no rotation attempt, no retry, no account/provider
    // fallback. Deltas already sent stay sent; no done event is fabricated
    // and nothing is committed through the host callback.
    await writeError(ctx.stream, first.message)
  } else if (await refreshAfterAuthFailure(ctx)) {
    await retryOnce(ctx)
  }
}

export { streamChat, writeError }
export type { PersistCompletedTurn, TurnContext }
