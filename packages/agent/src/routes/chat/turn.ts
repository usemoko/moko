import { Agent } from '@earendil-works/pi-agent-core'
import type { AgentMessage } from '@earendil-works/pi-agent-core'
import type { Api, Credential, Message, Model } from '@earendil-works/pi-ai'
import type { ChatDoneGrounding, ChatDonePayload, ChatMessage } from '@moko/agent-contract'
import {
  ChatDeltaPayload,
  ChatDonePayload as ChatDoneSchema,
  ChatErrorPayload,
  ChatHintOfferedPayload,
  ChatPracticePayload,
  ChatSolutionSeenPayload,
} from '@moko/agent-contract'
import type { LearningEffect } from '@moko/learning'
import type { TeachingTurnMode } from '@moko/learning/teaching'
import type { SSEStreamingApi } from 'hono/streaming'

import type { ActiveModelSelection, AgentSession } from '../../session.js'
import { markAccountGroundingIneligible } from '../../session/accounts.js'
import { modelsForCredential } from '../../session/turn.js'
import { checked } from '../shared.js'
import { createLearningRunState, toolsForMode } from './learning-tools.js'
import type { LearningRunState } from './learning-tools.js'

/**
 * Host-supplied persistence for a completed reply. Returns an error message
 * when the host cannot save (chat deleted, or a structured effect refused);
 * the runner then emits a terminal error instead of `done` / `practice`.
 */
type PersistCompletedTurn = (
  reply: ChatDonePayload,
  effects: LearningEffect[],
) => string | undefined

interface TurnContext {
  stream: SSEStreamingApi
  session: AgentSession
  model: Model<Api>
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
  /** Host persistence boundary; a message means do not emit successful `done`. */
  persistCompletedTurn: PersistCompletedTurn
  mode: TeachingTurnMode
  systemPrompt: string
  /** Feedback turns bind only this attempt id. */
  expectedAttemptId?: string
  /** Help turns bind tools to this unfinished problem id. */
  problemId?: string
  /** Validated Focus discussion unlocks revise_focus on this turn. */
  allowFocusRevise?: boolean
  grounding?: ChatDoneGrounding
  /** Passage ids offered as source excerpts this turn (solution refs must subset). */
  offeredPassageIds?: ReadonlySet<string>
}

type TurnResult =
  | {
      outcome: 'done'
      text: string
      effects: LearningEffect[]
      practice?: { id: string; statement: string }
    }
  | { outcome: 'auth-expired'; message: string }
  | { outcome: 'error'; message: string }

/** Safe notices for help turns — never include hint/solution tool args. */
const HELP_FALLBACK =
  'I can clarify what the problem asks, offer a hint you can accept above the chat, or note if a solution was given away. Ask about the problem when you are ready.'
const HELP_HINT_NOTICE =
  'I prepared a hint. Accept it above the chat when you want to see it — it will not appear until then.'
const HELP_SOLUTION_NOTICE =
  'I recorded that the solution was given away. You can open a fresh practice problem when you want one.'
const STRUCTURED_TURN_ERROR = 'The model could not complete this turn.'

function isStructuredMode(mode: TeachingTurnMode): boolean {
  return mode === 'problem' || mode === 'feedback' || mode === 'help'
}

function toPiMessage(message: ChatMessage, ctx: TurnContext): Message {
  if (message.role === 'user') {
    return { role: 'user', content: message.text, timestamp: message.createdAt }
  }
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

function isAuthFailure(message: string): boolean {
  return /\b401\b/iu.test(message)
}

/** Client-facing errors must never carry tool args or freeform model dumps. */
function safeErrorMessage(mode: TeachingTurnMode, message: string): string {
  if (!isStructuredMode(mode)) {
    return message
  }
  if (isAuthFailure(message)) {
    return message
  }
  // Keep our own short terminal messages; strip anything that might echo tools.
  if (
    message === 'No practice problem was created.' ||
    message === 'No attempt feedback was produced.' ||
    message === 'turn ended without an assistant message' ||
    message === 'turn ended without a terminal event' ||
    message === 'stream ended without a terminal event' ||
    message.startsWith('ChatGPT ended the response')
  ) {
    return message
  }
  return STRUCTURED_TURN_ERROR
}

async function writeError(stream: SSEStreamingApi, message: string): Promise<void> {
  const payload = checked(ChatErrorPayload, { message })
  await stream.writeSSE({ event: 'error', data: JSON.stringify(payload) })
}

async function writeDone(
  ctx: TurnContext,
  text: string,
  effects: LearningEffect[],
  practice: { id: string; statement: string } | undefined,
): Promise<void> {
  const { provider, account, model } = ctx.selection
  const payload = checked(ChatDoneSchema, {
    text,
    provider,
    account,
    model,
    ...(ctx.grounding !== undefined ? { grounding: ctx.grounding } : {}),
  })
  const persistError = ctx.persistCompletedTurn(payload, effects)
  if (persistError !== undefined) {
    await writeError(ctx.stream, persistError)
    return
  }
  if (practice !== undefined) {
    const frame = checked(ChatPracticePayload, {
      id: practice.id,
      statement: practice.statement,
    })
    await ctx.stream.writeSSE({
      event: 'practice',
      data: JSON.stringify(frame),
    })
  }
  for (const effect of effects) {
    if (effect.kind === 'hint-offered') {
      const frame = checked(ChatHintOfferedPayload, {
        problemId: effect.problemId,
        id: effect.id,
      })
      await ctx.stream.writeSSE({
        event: 'hint-offered',
        data: JSON.stringify(frame),
      })
    } else if (effect.kind === 'solution-seen') {
      const frame = checked(ChatSolutionSeenPayload, { problemId: effect.problemId })
      await ctx.stream.writeSSE({
        event: 'solution-seen',
        data: JSON.stringify(frame),
      })
    }
  }
  await ctx.stream.writeSSE({
    event: 'done',
    data: JSON.stringify(payload),
  })
}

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

/** Problem/feedback/help turns never stream freeform prose (solution leak risk). */
function suppressDeltas(ctx: TurnContext): boolean {
  return isStructuredMode(ctx.mode)
}

function helpDoneText(run: LearningRunState): string {
  if (run.replyText !== undefined) {
    // Authoritative clarification only — never mix streamed freeform.
    return run.replyText
  }
  if (run.effects.some((effect) => effect.kind === 'hint-offered')) {
    return HELP_HINT_NOTICE
  }
  if (run.effects.some((effect) => effect.kind === 'solution-seen')) {
    return HELP_SOLUTION_NOTICE
  }
  return HELP_FALLBACK
}

function turnOutcome(message: AgentMessage, siwc: boolean, run: LearningRunState): TurnResult {
  if (message.role !== 'assistant') {
    return { outcome: 'error', message: 'turn ended without an assistant message' }
  }
  if (message.stopReason === 'error' || message.stopReason === 'aborted') {
    const detail = message.errorMessage ?? 'unknown error'
    if (isAuthFailure(detail)) {
      return { outcome: 'auth-expired', message: detail }
    }
    // Keep the raw provider message: SIWC terminal detection runs before
    // safeErrorMessage at the stream boundary for every turn kind.
    return { outcome: 'error', message: detail }
  }
  // SIWC length stop is not a successful completion on the Responses route.
  if (siwc && message.stopReason === 'length') {
    return {
      outcome: 'error',
      message:
        'ChatGPT ended the response before completing it (the reply was cut off at the model output limit); please ask again',
    }
  }

  const streamedText = message.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('')

  // Problem: statement is the durable assistant text (no freeform leak).
  // Feedback: tool text only. Help: clarification or safe notice only.
  // Normal check: keep streamed explanation and append the authoritative
  // question when it is not already present.
  let text = streamedText
  if (run.mode === 'problem') {
    text = run.practice?.statement ?? ''
  } else if (run.mode === 'feedback') {
    text = run.replyText ?? ''
  } else if (run.mode === 'help') {
    text = helpDoneText(run)
  } else if (run.replyText !== undefined) {
    if (streamedText.length === 0) {
      text = run.replyText
    } else if (streamedText === run.replyText || streamedText.includes(run.replyText)) {
      text = streamedText
    } else {
      text = `${streamedText.trimEnd()}\n\n${run.replyText}`
    }
  } else if (run.sawToolCall) {
    text = ''
  }

  if (run.mode === 'problem' && run.practice === undefined) {
    return { outcome: 'error', message: 'No practice problem was created.' }
  }
  if (run.mode === 'feedback' && run.replyText === undefined) {
    return { outcome: 'error', message: 'No attempt feedback was produced.' }
  }

  return {
    outcome: 'done',
    text,
    effects: [...run.effects],
    practice: run.practice,
  }
}

/**
 * One streaming turn with the teaching system prompt and mode-scoped learning
 * tools. A hard streamFn gate blocks any second provider request after the
 * first assistant response that involved tools (or structured modes), so
 * mixed/unknown batches cannot echo hidden arguments outbound.
 */
async function runTurn(ctx: TurnContext, signal: AbortSignal): Promise<TurnResult> {
  let text = ''
  let outcome = undefined as TurnResult | undefined
  const run = createLearningRunState(
    ctx.mode,
    ctx.expectedAttemptId,
    ctx.problemId,
    ctx.offeredPassageIds,
    ctx.allowFocusRevise === true,
  )
  const siwc = ctx.selection.provider === 'openai' && ctx.credential.type === 'oauth'

  let providerCalls = 0
  let lockFurtherProviderCalls = isStructuredMode(ctx.mode)
  const models = modelsForCredential(ctx.session.models, ctx.selection.provider, ctx.credential)

  const agent = new Agent({
    initialState: {
      model: ctx.model,
      systemPrompt: ctx.systemPrompt,
      tools: toolsForMode(run),
    },
    streamFn: (model, context, options) => {
      if (lockFurtherProviderCalls && providerCalls >= 1) {
        throw new Error('provider request blocked after structured tool turn')
      }
      providerCalls += 1
      return models.streamSimple(model, context, { ...options, transport: 'sse' })
    },
    finishTurn: async (turn) => {
      // Unknown/unparseable tool paths may omit terminate; end whenever any
      // tool result landed so mixed batches never continue to the provider.
      if (turn.toolResults.length > 0 || lockFurtherProviderCalls) {
        return { action: 'end' }
      }
      return undefined
    },
    afterToolCall: async () => ({ terminate: true }),
    toolExecution: 'sequential',
  })
  const abortAgent = () => agent.abort()
  signal.addEventListener('abort', abortAgent, { once: true })

  const unsubscribe = agent.subscribe(async (event) => {
    if (event.type === 'tool_execution_start') {
      run.sawToolCall = true
      lockFurtherProviderCalls = true
    } else if (
      event.type === 'message_update' &&
      event.assistantMessageEvent.type === 'text_delta'
    ) {
      if (suppressDeltas(ctx) || run.sawToolCall) {
        text += event.assistantMessageEvent.delta
        return
      }
      text = await emitDelta(ctx, text, event.assistantMessageEvent.delta)
    } else if (event.type === 'turn_end') {
      outcome = turnOutcome(event.message, siwc, run)
    }
  })

  try {
    signal.throwIfAborted()
    await agent.prompt(ctx.history.map((message) => toPiMessage(message, ctx)))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes('provider request blocked after structured tool turn')) {
      return (
        outcome ?? {
          outcome: 'error',
          message: 'turn ended without a terminal event',
        }
      )
    }
    throw error
  } finally {
    signal.removeEventListener('abort', abortAgent)
    unsubscribe()
  }
  return outcome ?? { outcome: 'error', message: 'stream ended without a terminal event' }
}

async function refreshAfterAuthFailure(ctx: TurnContext): Promise<Credential | undefined> {
  try {
    return await ctx.session.forceRefresh(ctx.accountRowId)
  } catch (error) {
    if (!ctx.stream.aborted) {
      const message = error instanceof Error ? error.message : String(error)
      await writeError(ctx.stream, `provider credential refresh failed: ${message}`)
    }
    return undefined
  }
}

function markGroundingIfSiwcTerminal(ctx: TurnContext, message: string): void {
  if (!message.includes('subscription_sharing_user_not_eligible')) return
  markAccountGroundingIneligible(
    ctx.session.credentialStore,
    ctx.selection.provider,
    ctx.selection.account,
  )
}

async function emitTerminalError(ctx: TurnContext, rawMessage: string): Promise<void> {
  markGroundingIfSiwcTerminal(ctx, rawMessage)
  await writeError(ctx.stream, safeErrorMessage(ctx.mode, rawMessage))
}

async function retryOnce(ctx: TurnContext, signal: AbortSignal): Promise<void> {
  const retry = await runTurn(ctx, signal)
  if (signal.aborted || ctx.stream.aborted) return
  if (retry.outcome === 'done') {
    await writeDone(ctx, retry.text, retry.effects, retry.practice)
  } else if (retry.outcome === 'auth-expired') {
    await writeError(ctx.stream, 'provider credential is still rejected after refresh')
  } else {
    await emitTerminalError(ctx, retry.message)
  }
}

async function streamChat(ctx: TurnContext): Promise<void> {
  const controller = new AbortController()
  ctx.stream.onAbort(() => controller.abort())
  if (ctx.stream.aborted) controller.abort()
  try {
    if (controller.signal.aborted) return
    const first = await runTurn(ctx, controller.signal)
    if (controller.signal.aborted || ctx.stream.aborted) return
    if (first.outcome === 'done') {
      await writeDone(ctx, first.text, first.effects, first.practice)
    } else if (first.outcome === 'error' || ctx.credential.type !== 'oauth') {
      await emitTerminalError(ctx, first.message)
    } else {
      const credential = await refreshAfterAuthFailure(ctx)
      if (credential && !controller.signal.aborted && !ctx.stream.aborted) {
        await retryOnce({ ...ctx, credential }, controller.signal)
      }
    }
  } catch (error) {
    if (!controller.signal.aborted && !ctx.stream.aborted) throw error
  }
}

export { streamChat, writeError }
export type { PersistCompletedTurn, TurnContext }
