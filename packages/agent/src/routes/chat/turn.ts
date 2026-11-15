import { Agent } from '@earendil-works/pi-agent-core'
import type { AgentMessage } from '@earendil-works/pi-agent-core'
import type { Api, Message, Model } from '@earendil-works/pi-ai'
import type { ChatMessage } from '@moko/agent-contract'
import { ChatDeltaPayload, ChatDonePayload, ChatErrorPayload } from '@moko/agent-contract'
import type { SSEStreamingApi } from 'hono/streaming'

import type { ActiveModelSelection, AgentSession } from '../../session.js'
import { checked } from '../shared.js'

/** Everything one streaming turn needs, threaded through the helpers. */
interface TurnContext {
  stream: SSEStreamingApi
  session: AgentSession
  model: Model<Api>
  /** The selection this turn runs on (done-event attribution). */
  selection: ActiveModelSelection
  /** The selected account's store row: the 401-refresh target. */
  accountRowId: number
  history: ChatMessage[]
  /** Assistant text already emitted to the client (across attempts). */
  committed: number
}

type TurnResult =
  | { outcome: 'done'; text: string }
  | { outcome: 'auth-expired' }
  | { outcome: 'error'; message: string }

function toPiMessage(message: ChatMessage, ctx: TurnContext): Message {
  if (message.role === 'user') {
    return { role: 'user', content: message.content, timestamp: Date.now() }
  }
  // History attribution: the recorded triple when the gui supplied one,
  // else the current turn's selection. The catalog lookup keeps api and
  // canonical model id faithful to the turn that produced the message.
  const provider = message.provider ?? ctx.selection.provider
  const modelId = message.model ?? ctx.selection.model
  const recorded = ctx.session.models.getModel(provider, modelId) ?? ctx.model
  return {
    role: 'assistant',
    content: [{ type: 'text', text: message.content }],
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
  const payload = checked(ChatErrorPayload, { message })
  await stream.writeSSE({ event: 'error', data: JSON.stringify(payload) })
}

async function writeDone(ctx: TurnContext, text: string): Promise<void> {
  const { provider, account, model } = ctx.selection
  const payload = checked(ChatDonePayload, { text, provider, account, model })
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
  // pi-agent-core runs the turn cycle: the selected model, pi's default
  // system prompt (none is set), transcript supplied per request. A fresh
  // agent per attempt keeps the sidecar free of chat state. The transport
  // is pinned to SSE: the sidecar is a server process (the Codex WebSocket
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
      outcome = turnOutcome(event.message)
    }
  })
  await agent.prompt(ctx.history.map((message) => toPiMessage(message, ctx)))
  unsubscribe()
  return outcome ?? { outcome: 'error', message: 'stream ended without a terminal event' }
}

// Force a rotation after an auth failure; the rotated credential is
// persisted into the credential store by the session layer.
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
  } else if (await refreshAfterAuthFailure(ctx)) {
    await retryOnce(ctx)
  }
}

export { streamChat, writeError }
export type { TurnContext }
