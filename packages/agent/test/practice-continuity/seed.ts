import { expect } from 'vite-plus/test'

import type { AgentApp } from '../../src/index'
import {
  AnthropicMock,
  assistantReply,
  createChat,
  mockAnthropicApi,
  sseResponse,
} from '../chat/helpers'
import type { AnthropicCalls, MessagesRequest } from '../chat/helpers'
import { expectSseOk } from '../sse'
import { bodyHas, expectActiveProblem } from './checks'
import type { OutboundExpectation } from './checks'
import { DRAFT, HINT, SOLUTION, STATEMENT } from './fixtures'
import { drain, postChatBody, postPractice, toolUseReply } from './http'
import type { DrainResult } from './http'

interface SeededProblem {
  chatId: string
  problemId: string
}

type LaterReply = (request: MessagesRequest, index: number) => Response

interface HintAccept {
  app: AgentApp
  chatId: string
  problemId: string
  hintId: string
}

function proposeReply(): Response {
  return sseResponse(
    toolUseReply('propose_practice_problem', { statement: STATEMENT, solution: SOLUTION }),
  )
}

function hintReply(): Response {
  return sseResponse(toolUseReply('offer_hint', { text: HINT }))
}

function continuityReply(later: LaterReply, request: MessagesRequest, index: number): Response {
  if (index === 0) {
    return proposeReply()
  }
  if (index === 1) {
    return hintReply()
  }
  return later(request, index)
}

function anthropicContinuityMock(later: LaterReply): AnthropicCalls {
  return mockAnthropicApi({
    messages: (request, index) => continuityReply(later, request, index),
  })
}

function plainContinuityMock(): AnthropicCalls {
  return anthropicContinuityMock(() => sseResponse(assistantReply('still the same problem')))
}

function setupOrThrow(index: number): Response {
  if (index === 0) {
    return proposeReply()
  }
  if (index === 1) {
    return hintReply()
  }
  throw new Error('anthropic called after explicit provider switch')
}

function anthropicSetupMock(): AnthropicMock {
  return new AnthropicMock({
    messages: (_request, index) => setupOrThrow(index),
  })
}

function expectOpenProblem(practice: Record<string, unknown> | undefined): void {
  expect(practice).toMatchObject({ statement: STATEMENT })
  expect(practice).not.toHaveProperty('solution')
  expect(JSON.stringify(practice)).not.toContain(SOLUTION)
}

async function openPracticeProblem(app: AgentApp): Promise<SeededProblem> {
  const chat = await createChat(app)
  const opened = await postChatBody(app, { chatId: chat.id, action: 'practice' })
  expectSseOk(opened.response)
  const openDrain = await drain(opened.events)
  expectOpenProblem(openDrain.practice)
  return { chatId: chat.id, problemId: String(openDrain.practice?.id) }
}

async function saveContinuityDraft(
  app: AgentApp,
  chatId: string,
  problemId: string,
): Promise<void> {
  const saved = await postPractice({
    app,
    chatId,
    problemId,
    body: { action: 'save-draft', draft: DRAFT },
  })
  expect(saved.status).toBe(200)
  expect(saved.body).not.toHaveProperty('solution')
}

function assertHintGated(helpDrain: DrainResult, problemId: string): void {
  expect(helpDrain.hintOffered).toMatchObject({ problemId, id: expect.any(String) })
  expect(JSON.stringify(helpDrain)).not.toContain(HINT)
  expect(JSON.stringify(helpDrain)).not.toContain(SOLUTION)
}

async function acceptHint(accept: HintAccept): Promise<void> {
  const accepted = await postPractice({
    app: accept.app,
    chatId: accept.chatId,
    problemId: accept.problemId,
    body: { action: 'accept-hint', hintId: accept.hintId },
  })
  expect(accepted.status).toBe(200)
  await expectActiveProblem(accept.app, accept.chatId, accept.problemId)
}

async function acceptContinuityHint(
  app: AgentApp,
  chatId: string,
  problemId: string,
): Promise<void> {
  const help = await postChatBody(app, { chatId, text: 'I am stuck on the first step' })
  expectSseOk(help.response)
  const helpDrain = await drain(help.events)
  assertHintGated(helpDrain, problemId)
  await acceptHint({ app, chatId, problemId, hintId: String(helpDrain.hintOffered?.id) })
}

function assertEachSeedRequest(requests: MessagesRequest[], expected: OutboundExpectation): void {
  for (const request of requests) {
    expect(request.authorization).toBe(expected.authorization)
    expect(request.body.model).toBe(expected.model)
    expect(bodyHas(request.body, SOLUTION)).toBe(false)
  }
}

function assertHintTurn(body: Record<string, unknown> | undefined, problemId: string): void {
  expect(body).toBeDefined()
  const turn = body ?? {}
  expect(bodyHas(turn, problemId)).toBe(true)
  expect(bodyHas(turn, STATEMENT)).toBe(true)
  expect(bodyHas(turn, DRAFT)).toBe(true)
  expect(bodyHas(turn, HINT)).toBe(false)
}

function assertSeedOutbound(
  api: AnthropicCalls,
  expected: OutboundExpectation,
  problemId: string,
): void {
  expect(api.messages).toHaveLength(2)
  assertEachSeedRequest(api.messages, expected)
  assertHintTurn(api.messages[1]?.body, problemId)
}

async function seedUnfinished(
  app: AgentApp,
  api: AnthropicCalls,
  expected: OutboundExpectation,
): Promise<SeededProblem> {
  const opened = await openPracticeProblem(app)
  await saveContinuityDraft(app, opened.chatId, opened.problemId)
  await acceptContinuityHint(app, opened.chatId, opened.problemId)
  assertSeedOutbound(api, expected, opened.problemId)
  return opened
}

export { anthropicContinuityMock, anthropicSetupMock, plainContinuityMock, seedUnfinished }
export type { SeededProblem }
