import { Agent } from '@earendil-works/pi-agent-core'
import type { AgentMessage, AgentTool } from '@earendil-works/pi-agent-core'
import type { Api, AssistantMessage, Credential, Message, Model } from '@earendil-works/pi-ai'
import type {
  AdaptationNote,
  ChatDoneGrounding,
  ChatDonePayload,
  ChatMessage,
  ReasoningLevel,
  TeachingNote,
} from '@moko/agent-contract'
import {
  ChatAdaptationPayload,
  ChatCodeNotesPayload,
  ChatCodeEditorOpenPayload,
  ChatDeltaPayload,
  ChatDonePayload as ChatDoneSchema,
  ChatErrorPayload,
  ChatFiledPayload,
  ChatHintOfferedPayload,
  ChatNotedPayload,
  ChatPathProposedPayload,
  ChatPracticePayload,
  ChatSolutionSeenPayload,
} from '@moko/agent-contract'
import type { LearningEffect } from '@moko/learning'
import type { FormatPlan } from '@moko/learning/practice-format'
import type { TeachingTurnMode } from '@moko/learning/teaching'
import type { SSEStreamingApi } from 'hono/streaming'

import type { PracticeRunner } from '../../runner/practice-tests.js'
import type { ActiveModelSelection, AgentSession } from '../../session.js'
import { markAccountGroundingIneligible } from '../../session/accounts.js'
import { modelsForCredential } from '../../session/turn.js'
import { checked } from '../shared.js'
import { userContents } from './attachments.js'
import { moveTailBreakpoint, TURN_CONTEXT_HEADER } from './cache-breakpoint.js'
import { createLearningRunState, TEACHING_NOTE_TOOL, toolsForMode } from './learning-tools.js'
import type { LearningRunState } from './learning-tools.js'
import { PREDICTION_CHECK_TOOL } from './prediction-check-tool.js'
import { isRepoTool, MAX_REPO_ROUNDS } from './repo-tools.js'
import { MAX_TOOL_RETRIES } from './tool-refusals.js'
import { logUsage } from './usage-log.js'

type PersistCompletedTurn = (
  reply: ChatDonePayload,
  effects: LearningEffect[],
) => string | undefined

interface TurnContext {
  stream: SSEStreamingApi
  session: AgentSession
  model: Model<Api>
  selection: ActiveModelSelection
  accountRowId: number
  credential: Credential
  history: ChatMessage[]
  committed: number
  persistCompletedTurn: PersistCompletedTurn
  mode: TeachingTurnMode
  systemPrompt: string
  turnContext?: string
  chatId?: string
  expectedAttemptId?: string
  problemId?: string
  allowFocusRevise?: boolean
  pendingCheck?: boolean
  grounding?: ChatDoneGrounding
  offeredPassageIds?: ReadonlySet<string>
  reasoning?: ReasoningLevel
  announcedAdaptations?: () => AdaptationNote[]
  allowTeachingNote?: boolean
  recordedNotes?: (effects: readonly LearningEffect[]) => TeachingNote[]
  repoTools?: AgentTool[]
  contextTools?: AgentTool[]
  filed?: () => Promise<ChatFiledPayload | undefined>
  pathProposed?: () =>
    | ChatPathProposedPayload
    | undefined
    | Promise<ChatPathProposedPayload | undefined>
  toolless?: boolean
  forcePrediction?: boolean
  codeNotes?: () => ChatCodeNotesPayload | undefined
  codeEditorOpened?: () => ChatCodeEditorOpenPayload | undefined
  runner?: PracticeRunner
  formatPlan?: FormatPlan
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

function toPiMessage(
  message: ChatMessage,
  ctx: TurnContext,
  content?: string,
  tail?: string,
): Message {
  if (message.role === 'user') {
    const text = content ?? message.text
    return {
      role: 'user',
      content:
        tail === undefined
          ? text
          : [
              { type: 'text', text },
              { type: 'text', text: tail },
            ],
      timestamp: message.createdAt,
    }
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

function safeErrorMessage(mode: TeachingTurnMode, message: string): string {
  if (!isStructuredMode(mode)) {
    return message
  }
  if (isAuthFailure(message)) {
    return message
  }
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
  for (const note of ctx.announcedAdaptations?.() ?? []) {
    const frame = checked(ChatAdaptationPayload, note)
    await ctx.stream.writeSSE({ event: 'adaptation', data: JSON.stringify(frame) })
  }
  for (const note of ctx.recordedNotes?.(effects) ?? []) {
    const frame = checked(ChatNotedPayload, note)
    await ctx.stream.writeSSE({ event: 'noted', data: JSON.stringify(frame) })
  }
  const filed = await ctx.filed?.()
  if (filed !== undefined) {
    await ctx.stream.writeSSE({
      event: 'filed',
      data: JSON.stringify(checked(ChatFiledPayload, filed)),
    })
  }
  const proposed = await ctx.pathProposed?.()
  if (proposed !== undefined) {
    await ctx.stream.writeSSE({
      event: 'path-proposed',
      data: JSON.stringify(checked(ChatPathProposedPayload, proposed)),
    })
  }
  const codeNotes = ctx.codeNotes?.()
  if (codeNotes !== undefined) {
    await ctx.stream.writeSSE({
      event: 'code-notes',
      data: JSON.stringify(checked(ChatCodeNotesPayload, codeNotes)),
    })
  }
  const editor = ctx.codeEditorOpened?.()
  if (editor !== undefined) {
    await ctx.stream.writeSSE({
      event: 'code-editor-open',
      data: JSON.stringify(checked(ChatCodeEditorOpenPayload, editor)),
    })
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

function suppressDeltas(ctx: TurnContext): boolean {
  return isStructuredMode(ctx.mode)
}

function helpDoneText(run: LearningRunState): string {
  if (run.replyText !== undefined) {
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

function hasText(message: AssistantMessage): boolean {
  return message.content.some((block) => block.type === 'text' && block.text.trim() !== '')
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
    return { outcome: 'error', message: detail }
  }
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
  if (run.sawToolCall && text.trim().length === 0 && run.effects.length === 0) {
    return { outcome: 'error', message: 'The tutor could not finish that reply. Try again.' }
  }
  if (text.trim().length === 0 && run.effects.length === 0) {
    return { outcome: 'error', message: 'The model sent back an empty reply. Try again.' }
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

async function runTurn(ctx: TurnContext, signal: AbortSignal): Promise<TurnResult> {
  let text = ''
  let outcome = undefined as TurnResult | undefined
  const run = createLearningRunState(
    ctx.mode,
    ctx.expectedAttemptId,
    ctx.problemId,
    ctx.offeredPassageIds,
    ctx.allowFocusRevise === true,
    ctx.pendingCheck === true,
    ctx.allowTeachingNote === true,
    ctx.runner,
    ctx.formatPlan,
  )
  const siwc =
    (ctx.selection.provider === 'openai' || ctx.selection.provider === 'openai-codex') &&
    ctx.credential.type === 'oauth'

  let providerCalls = 0
  let repoRounds = 0
  let toolRetries = 0
  let lockFurtherProviderCalls = isStructuredMode(ctx.mode)
  const models = modelsForCredential(ctx.session.models, ctx.selection.provider, ctx.credential)

  const modeTools =
    ctx.toolless === true
      ? []
      : ctx.forcePrediction === true
        ? toolsForMode(run).filter((tool) => tool.name === PREDICTION_CHECK_TOOL)
        : toolsForMode(run)
  const freeTools = [...(ctx.repoTools ?? []), ...(ctx.contextTools ?? [])]
  const freeNames = new Set(freeTools.map((tool) => tool.name))
  const isFreeTool = (name: string): boolean => isRepoTool(name) || freeNames.has(name)
  const continuesTurn = (name: string, message: AssistantMessage): boolean =>
    isFreeTool(name) || (name === TEACHING_NOTE_TOOL && !hasText(message))
  const retryable = new Set(modeTools.map((tool) => tool.name))
  const agent = new Agent({
    initialState: {
      model: ctx.model,
      systemPrompt: ctx.systemPrompt,
      tools: [...modeTools, ...freeTools],
      ...(ctx.reasoning !== undefined ? { thinkingLevel: ctx.reasoning } : {}),
    },
    streamFn: (model, context, options) => {
      if (lockFurtherProviderCalls && providerCalls >= 1 + repoRounds + toolRetries) {
        throw new Error('provider request blocked after structured tool turn')
      }
      providerCalls += 1
      return models.streamSimple(model, context, {
        ...options,
        transport: 'sse',
        ...(model.api === 'anthropic-messages'
          ? {
              onPayload: async (payload, target) =>
                moveTailBreakpoint((await options?.onPayload?.(payload, target)) ?? payload),
            }
          : {}),
      })
    },
    finishTurn: async (turn) => {
      const repoOnly =
        turn.toolResults.length > 0 &&
        turn.toolResults.every((result) => continuesTurn(result.toolName, turn.message))
      if (repoOnly && repoRounds < MAX_REPO_ROUNDS) {
        repoRounds += 1
        return undefined
      }
      const refusedOnly =
        turn.toolResults.length > 0 &&
        turn.toolResults.every((result) => result.isError && retryable.has(result.toolName)) &&
        run.effects.length === 0 &&
        run.replyText === undefined
      if (refusedOnly && toolRetries < MAX_TOOL_RETRIES) {
        toolRetries += 1
        return undefined
      }
      if (turn.toolResults.length > 0 || lockFurtherProviderCalls) {
        return { action: 'end' }
      }
      return undefined
    },
    afterToolCall: async ({ assistantMessage, toolCall, isError }) => ({
      terminate:
        !continuesTurn(toolCall.name, assistantMessage) &&
        !(isError && retryable.has(toolCall.name) && toolRetries < MAX_TOOL_RETRIES),
    }),
    toolExecution: 'sequential',
  })
  const abortAgent = () => agent.abort()
  signal.addEventListener('abort', abortAgent, { once: true })

  const unsubscribe = agent.subscribe(async (event) => {
    if (event.type === 'tool_execution_start') {
      if (isFreeTool(event.toolName) || event.toolName === TEACHING_NOTE_TOOL) return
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
      logUsage(ctx, providerCalls, event.message)
      outcome = turnOutcome(event.message, siwc, run)
      if (
        ctx.forcePrediction === true &&
        outcome.outcome === 'done' &&
        !outcome.effects.some((effect) => effect.kind === 'check')
      ) {
        outcome = { outcome: 'error', message: 'No prediction check was asked. Try again.' }
      }
    }
  })

  try {
    signal.throwIfAborted()
    const contents = userContents(ctx.history)
    const last = ctx.history.length - 1
    const tail =
      ctx.turnContext !== undefined && ctx.turnContext !== ''
        ? `${TURN_CONTEXT_HEADER}\n\n${ctx.turnContext}`
        : undefined
    await agent.prompt(
      ctx.history.map((message, index) =>
        toPiMessage(message, ctx, contents[index], index === last ? tail : undefined),
      ),
    )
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
