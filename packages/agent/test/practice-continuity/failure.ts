import { expect } from 'vite-plus/test'

import { assistantReply, jsonError, sseResponse } from '../chat/helpers'
import type { AnthropicCalls } from '../chat/helpers'
import { expectSseOk } from '../sse'
import { expectActiveProblem, expectSelectedAnthropic } from './checks'
import {
  accountKey,
  adaExpected,
  expectSelection,
  FAILED_TEXT,
  graceExpected,
  HINT,
  MODEL_A,
  select,
  selectAdaSelection,
  SOLUTION,
  twoAnthropicApp,
} from './fixtures'
import type { SelectionBody } from './fixtures'
import { chatDetail, continueOnSelection, drain, postChatBody, readPractice } from './http'
import type { DrainResult } from './http'
import { anthropicContinuityMock, seedUnfinished } from './seed'
import type { SeededProblem } from './seed'

interface FailGate {
  fail: boolean
}

interface FailureCase extends SeededProblem {
  gate: FailGate
  api: AnthropicCalls
  app: Awaited<ReturnType<typeof twoAnthropicApp>>
  grace: string
  adaSelection: SelectionBody
}

interface PracticeSnap {
  intact: string
  messagesBefore: number
}

function failingThenOk(gate: FailGate): Response {
  if (gate.fail) {
    return jsonError(500, 'api_error', 'upstream exploded')
  }
  return sseResponse(assistantReply('still the same problem'))
}

async function seedFailureCase(): Promise<FailureCase> {
  const gate = { fail: true }
  const api = anthropicContinuityMock(() => failingThenOk(gate))
  const app = await twoAnthropicApp()
  const adaSelection = await selectAdaSelection(app, MODEL_A)
  const grace = await accountKey(app, 'anthropic', 'grace@example.com')
  const seeded = await seedUnfinished(app, api, adaExpected())
  return { gate, api, app, grace, adaSelection, ...seeded }
}

async function snapshotPractice(app: FailureCase['app'], chatId: string): Promise<PracticeSnap> {
  const practice = await readPractice(app, chatId)
  const detail = await chatDetail(app, chatId)
  return { intact: JSON.stringify(practice.problem), messagesBefore: detail.messages.length }
}

function assertFailedDrain(drained: DrainResult): void {
  expect(drained.done).toBeUndefined()
  expect(drained.practice).toBeUndefined()
  expect(drained.error).toBeDefined()
  expect(drained.error).not.toContain(SOLUTION)
  expect(drained.error).not.toContain(HINT)
}

async function assertPracticeIntact(
  app: FailureCase['app'],
  chatId: string,
  snap: PracticeSnap,
): Promise<void> {
  const practice = await readPractice(app, chatId)
  const detail = await chatDetail(app, chatId)
  expect(JSON.stringify(practice.problem)).toBe(snap.intact)
  expect(detail.messages).toHaveLength(snap.messagesBefore)
  expect(JSON.stringify(detail)).not.toContain(FAILED_TEXT)
}

async function runFailedTurn(caze: FailureCase): Promise<void> {
  const snap = await snapshotPractice(caze.app, caze.chatId)
  const failed = await postChatBody(caze.app, { chatId: caze.chatId, text: FAILED_TEXT })
  expectSseOk(failed.response)
  const drained = await drain(failed.events)
  assertFailedDrain(drained)
  await assertPracticeIntact(caze.app, caze.chatId, snap)
}

function assertNoGraceYet(api: AnthropicCalls): void {
  const graceAuth = graceExpected().authorization
  expect(api.messages.some((request) => request.authorization === graceAuth)).toBe(false)
}

async function assertFailedKeptAda(caze: FailureCase): Promise<void> {
  await expectSelection(caze.app, caze.adaSelection)
  expectSelectedAnthropic(caze.api.messages.slice(2), adaExpected(), caze.problemId)
  assertNoGraceYet(caze.api)
}

async function retryOnAda(caze: FailureCase): Promise<void> {
  caze.gate.fail = false
  const retryAt = caze.api.messages.length
  await continueOnSelection({
    app: caze.app,
    chatId: caze.chatId,
    text: 'Retry the same problem on this account',
    selection: caze.adaSelection,
  })
  expectSelectedAnthropic(caze.api.messages.slice(retryAt), adaExpected(), caze.problemId)
  expect(JSON.stringify(caze.api.messages.slice(retryAt))).not.toContain(FAILED_TEXT)
  assertNoGraceYet(caze.api)
  await expectActiveProblem(caze.app, caze.chatId, caze.problemId)
}

async function continueOnGraceAfterFail(caze: FailureCase): Promise<void> {
  const selection: SelectionBody = {
    provider: 'anthropic',
    account: caze.grace,
    model: MODEL_A,
  }
  await select(caze.app, selection)
  const reselectAt = caze.api.messages.length
  await continueOnSelection({
    app: caze.app,
    chatId: caze.chatId,
    text: 'Continue after I chose the other account',
    selection,
  })
  expectSelectedAnthropic(caze.api.messages.slice(reselectAt), graceExpected(), caze.problemId)
  const graceAuth = graceExpected().authorization
  expect(
    caze.api.messages.slice(0, reselectAt).some((request) => request.authorization === graceAuth),
  ).toBe(false)
  await expectActiveProblem(caze.app, caze.chatId, caze.problemId)
}

async function keepsStateThroughFailureThenContinues(): Promise<void> {
  const caze = await seedFailureCase()
  await runFailedTurn(caze)
  await assertFailedKeptAda(caze)
  await retryOnAda(caze)
  await continueOnGraceAfterFail(caze)
}

export { keepsStateThroughFailureThenContinues }
