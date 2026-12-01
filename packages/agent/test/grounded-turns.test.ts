/**
 * Grounded Project turn gates (#97): confirmation-required, unavailable,
 * general-help, confirmed excerpts, and unknown-project confirm 404.
 */

import { randomUUID } from 'node:crypto'

import type { ProviderAccount } from '@moko/agent-contract'
import { describe, expect, it } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import { mockAnthropicApi, startChatStream } from './chat/helpers'
import {
  createProjectChat,
  findAccount,
  harness,
  pinSelection,
  postConfirm,
  seedPdfSource,
  KIMI,
  KIMI_CONSOLE_KEY,
} from './grounded-turns-harness'
import type { Harness } from './grounded-turns-harness'
import {
  mockKimiChatJson,
  postChatBody,
  streamExpectEvent,
  streamExpectReply,
} from './grounded-turns-mocks'
import { expectDelta, expectDoneText, expectEvent, expectSseOk } from './sse'

async function openKimiWithGuide(reply: string): Promise<{
  ctx: Harness
  calls: { chats: Record<string, unknown>[] }
  projectId: string
  chatId: string
}> {
  const ctx = await harness('kimi')
  const calls = mockKimiChatJson(reply)
  const { projectId, chatId } = await createProjectChat(ctx.app)
  seedPdfSource(ctx.learning, projectId, {
    name: 'Quorum Guide',
    passages: [
      { text: 'Quorum requires a majority of voting nodes to agree on a value.', page: 3 },
    ],
  })
  return { ctx, calls, projectId, chatId }
}

function assertConfirmationPayload(payload: Record<string, unknown>, projectId: string): void {
  expect(payload).toMatchObject({
    projectId,
    provider: KIMI,
    dataKind: 'source-excerpts',
    recipient: 'Kimi For Coding',
  })
  expect(String(payload.account)).toMatch(/^key:/u)
  expect(String(payload.trainingNote)).toMatch(/Kimi For Coding/u)
}

async function caseConfirmationRequired(): Promise<void> {
  const { ctx, calls, projectId, chatId } = await openKimiWithGuide('should not run')
  const payload = await streamExpectEvent({
    app: ctx.app,
    text: 'How does quorum work?',
    chatId,
    eventName: 'confirmation-required',
  })
  assertConfirmationPayload(payload, projectId)
  expect(calls.chats).toHaveLength(0)
}

async function seedIneligibleProject(
  app: AgentApp,
  learning: Harness['learning'],
): Promise<{
  projectId: string
  chatId: string
}> {
  const ids = await createProjectChat(app)
  seedPdfSource(learning, ids.projectId, {
    name: 'Quorum Guide',
    passages: [
      { text: 'Quorum requires a majority of voting nodes to agree on a value.', page: 2 },
    ],
  })
  return ids
}

async function caseGroundingUnavailable(): Promise<void> {
  const { app, learning, store } = await harness('anthropic')
  store.upsertAuthCredential(KIMI, { type: 'api_key', key: KIMI_CONSOLE_KEY })
  const anthropic = await pinSelection(app, 'anthropic')
  mockAnthropicApi({
    messages: () => {
      throw new Error('provider must not run on grounding-unavailable')
    },
  })
  const { projectId, chatId } = await seedIneligibleProject(app, learning)
  const payload = await streamExpectEvent({
    app,
    text: 'Explain quorum from the guide',
    chatId,
    eventName: 'grounding-unavailable',
  })
  expect(payload).toMatchObject({ projectId, provider: 'anthropic', account: anthropic.key })
  const eligible = payload.eligibleAccounts as ProviderAccount[]
  expect(eligible.some((entry) => entry.provider === KIMI && entry.groundingEligible)).toBe(true)
  expect(eligible.every((entry) => entry.groundingEligible)).toBe(true)
}

async function caseGeneralHelp(): Promise<void> {
  const { ctx, calls, projectId, chatId } = await openKimiWithGuide('General help answer')
  seedPdfSource(ctx.learning, projectId, {
    name: 'Secret',
    passages: [{ text: 'SECRET_EXCERPT_TOKEN quorum majority voting nodes agree.', page: 4 }],
  })
  const stream = await postChatBody(ctx.app, {
    chatId,
    text: 'How does quorum work in general?',
    grounding: 'general-help',
  })
  expectSseOk(stream.response)
  await expectDelta(stream.events, 'General help answer')
  const done = await expectDoneText(stream.events, 'General help answer')
  expect(done.grounding).toEqual({ kind: 'general-help', sources: [] })
  expect(JSON.stringify(calls.chats[0])).not.toContain('SECRET_EXCERPT_TOKEN')
}

async function seedConfirmedSources(ctx: Harness): Promise<{
  projectId: string
  chatId: string
  sourceId: string
  accountKey: string
  calls: { chats: Record<string, unknown>[] }
}> {
  const calls = mockKimiChatJson('Grounded from the guide')
  const { projectId, chatId } = await createProjectChat(ctx.app)
  const { sourceId } = seedPdfSource(ctx.learning, projectId, {
    name: 'Quorum Guide',
    passages: [
      {
        text: 'QUORUM_EXCERPT_MARKER: a majority of voting nodes must agree before commit.',
        page: 7,
      },
      { text: 'Unrelated weather notes about rain and fog.', page: 1 },
    ],
  })
  const accounts = (await ctx.session.listAccounts()) as ProviderAccount[]
  const accountKey = findAccount(accounts, { provider: KIMI, type: 'api_key' })!.key
  return { projectId, chatId, sourceId, accountKey, calls }
}

async function prepareConfirmedTurn(): Promise<{
  app: AgentApp
  chatId: string
  sourceId: string
  accountKey: string
  calls: { chats: Record<string, unknown>[] }
}> {
  const ctx = await harness('kimi')
  const seeded = await seedConfirmedSources(ctx)
  const blocked = await startChatStream(ctx.app, 'How does quorum work?', seeded.chatId)
  await expectEvent(blocked.events, 'confirmation-required')
  expect(seeded.calls.chats).toHaveLength(0)
  expect(await postConfirm(ctx.groundingApp, seeded.projectId, seeded.accountKey)).toBe(204)
  return { app: ctx.app, ...seeded }
}

function assertGroundedDone(
  done: Record<string, unknown>,
  calls: { chats: Record<string, unknown>[] },
  expected: { accountKey: string; sourceId: string },
): void {
  expect(done).toMatchObject({
    provider: KIMI,
    account: expected.accountKey,
    grounding: {
      kind: 'grounded',
      sources: [{ sourceId: expected.sourceId, name: 'Quorum Guide', page: 7 }],
    },
  })
  const outbound = JSON.stringify(calls.chats[0])
  expect(outbound).toContain('QUORUM_EXCERPT_MARKER')
  expect(outbound).toContain('page 7')
  expect(outbound).not.toContain('weather notes')
}

async function caseAfterConfirm(): Promise<void> {
  const prepared = await prepareConfirmedTurn()
  const done = await streamExpectReply({
    app: prepared.app,
    text: 'How does quorum work?',
    chatId: prepared.chatId,
    reply: 'Grounded from the guide',
  })
  assertGroundedDone(done, prepared.calls, {
    accountKey: prepared.accountKey,
    sourceId: prepared.sourceId,
  })
}

async function caseUnrelatedMessageSkipsGate(): Promise<void> {
  const ctx = await harness('kimi')
  const calls = mockKimiChatJson('Weather is fine')
  const { projectId, chatId } = await createProjectChat(ctx.app, {
    goal: 'Master distributed quorum and voting nodes',
  })
  seedPdfSource(ctx.learning, projectId, {
    name: 'Quorum Guide',
    passages: [
      {
        text: 'QUORUM_EXCERPT_MARKER: a majority of voting nodes must agree before commit.',
        page: 7,
      },
    ],
  })
  // Message shares no informative tokens with the guide; goal must not force a gate.
  const done = await streamExpectReply({
    app: ctx.app,
    text: 'How is the weather in Lisbon today?',
    chatId,
    reply: 'Weather is fine',
  })
  expect(done.grounding).toBeUndefined()
  expect(calls.chats).toHaveLength(1)
  expect(JSON.stringify(calls.chats[0])).not.toContain('QUORUM_EXCERPT_MARKER')
}

async function casePersistedGroundingOnHistory(): Promise<void> {
  const prepared = await prepareConfirmedTurn()
  await streamExpectReply({
    app: prepared.app,
    text: 'How does quorum work?',
    chatId: prepared.chatId,
    reply: 'Grounded from the guide',
  })
  const detailRes = await prepared.app.request(`http://127.0.0.1/chats/${prepared.chatId}`)
  expect(detailRes.status).toBe(200)
  const detail = (await detailRes.json()) as {
    messages: { role: string; grounding?: unknown }[]
  }
  const assistant = detail.messages.filter((message) => message.role === 'assistant')
  expect(assistant.at(-1)?.grounding).toEqual({
    kind: 'grounded',
    sources: [{ sourceId: prepared.sourceId, name: 'Quorum Guide', page: 7 }],
  })
}

async function caseUnknownProjectConfirm(): Promise<void> {
  const { groundingApp } = await harness('kimi')
  expect(await postConfirm(groundingApp, randomUUID(), 'key:deadbeef')).toBe(404)
}

describe('confirmation and unavailable gates (#97)', () => {
  it('emits confirmation-required without calling the provider when unconfirmed eligible', async () => {
    await caseConfirmationRequired()
  })

  it('emits grounding-unavailable for ineligible accounts and lists eligibleAccounts', async () => {
    await caseGroundingUnavailable()
  })
})

describe('general-help and confirmed excerpts (#97)', () => {
  it('skips excerpts on general-help and labels done.grounding general-help', async () => {
    await caseGeneralHelp()
  })

  it('after confirm, sends excerpts, cites sources with page, and does not auto-switch', async () => {
    await caseAfterConfirm()
  })

  it('skips grounding gates when the message is unrelated even if the goal matches sources', async () => {
    await caseUnrelatedMessageSkipsGate()
  })

  it('persists done.grounding on the assistant ChatMessage history projection', async () => {
    await casePersistedGroundingOnHistory()
  })

  it('returns 404 from confirm for unknown projects', async () => {
    await caseUnknownProjectConfirm()
  })
})
