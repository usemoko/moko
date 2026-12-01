import { expect, vi } from 'vite-plus/test'

import type { AgentApp } from '../../src/index'
import { sseResponse } from '../chat/helpers'
import type { AnthropicCalls, AnthropicMock } from '../chat/helpers'
import { KIMI } from '../kimi/harness'
import { CHAT_COMPLETIONS_URL, kimiChatReply } from '../kimi/helpers'
import { expectActiveProblem, expectExcerpt, expectSelectedAnthropic } from './checks'
import {
  accountKey,
  adaExpected,
  bearer,
  crossProviderApp,
  expectSelection,
  graceExpected,
  KIMI_ACCESS,
  KIMI_MODEL,
  MODEL_A,
  MODEL_B,
  select,
  selectAda,
  singleAdaApp,
  twoAnthropicApp,
} from './fixtures'
import type { SelectionBody } from './fixtures'
import { continueOnSelection } from './http'
import { anthropicSetupMock, plainContinuityMock, seedUnfinished } from './seed'
import type { SeededProblem } from './seed'

interface AccountSeed extends SeededProblem {
  grace: string
}

interface ModelSeed extends SeededProblem {
  account: string
}

interface KimiChatRecord {
  authorization: string | null
  body: Record<string, unknown>
}

interface CrossSeed extends SeededProblem {
  kimi: string
}

interface KimiTakeover {
  anthropic: AnthropicMock
  chats: KimiChatRecord[]
  app: AgentApp
  seeded: CrossSeed
}

async function seedSelectedAda(app: AgentApp, api: AnthropicCalls): Promise<ModelSeed> {
  const account = await selectAda(app, MODEL_A)
  const seeded = await seedUnfinished(app, api, adaExpected())
  return { ...seeded, account }
}

async function continueOnModel(app: AgentApp, seeded: ModelSeed): Promise<void> {
  const selection = { provider: 'anthropic', account: seeded.account, model: MODEL_B }
  await select(app, selection)
  await continueOnSelection({
    app,
    chatId: seeded.chatId,
    text: 'Continue this problem on the new model',
    selection,
  })
}

function bearerFromAda(): string {
  return adaExpected().authorization
}

async function assertModelSwitched(
  api: AnthropicCalls,
  app: AgentApp,
  seeded: ModelSeed,
): Promise<void> {
  const continued = api.messages.slice(2)
  expectSelectedAnthropic(
    continued,
    { authorization: bearerFromAda(), model: MODEL_B },
    seeded.problemId,
  )
  expect(continued.some((request) => request.body.model === MODEL_A)).toBe(false)
  await expectActiveProblem(app, seeded.chatId, seeded.problemId)
}

async function continuesAfterModelSwitch(): Promise<void> {
  const api = plainContinuityMock()
  const app = await singleAdaApp()
  const seeded = await seedSelectedAda(app, api)
  await continueOnModel(app, seeded)
  await assertModelSwitched(api, app, seeded)
}

async function seedAdaBesideGrace(app: AgentApp, api: AnthropicCalls): Promise<AccountSeed> {
  await selectAda(app, MODEL_A)
  const grace = await accountKey(app, 'anthropic', 'grace@example.com')
  const seeded = await seedUnfinished(app, api, adaExpected())
  return { ...seeded, grace }
}

async function continueOnGrace(app: AgentApp, seeded: AccountSeed): Promise<void> {
  const selection = { provider: 'anthropic', account: seeded.grace, model: MODEL_A }
  await select(app, selection)
  await continueOnSelection({
    app,
    chatId: seeded.chatId,
    text: 'Continue this problem on the other account',
    selection,
  })
}

function assertGraceTookOver(api: AnthropicCalls, problemId: string): void {
  const continued = api.messages.slice(2)
  expectSelectedAnthropic(continued, graceExpected(), problemId)
  expect(continued.some((request) => request.authorization === bearerFromAda())).toBe(false)
}

async function continuesAfterAccountSwitch(): Promise<void> {
  const api = plainContinuityMock()
  const app = await twoAnthropicApp()
  const seeded = await seedAdaBesideGrace(app, api)
  await continueOnGrace(app, seeded)
  assertGraceTookOver(api, seeded.problemId)
  await expectActiveProblem(app, seeded.chatId, seeded.problemId)
}

function requestHref(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input
  }
  if (input instanceof URL) {
    return input.href
  }
  return input.url
}

function pushKimiChat(chats: KimiChatRecord[], init: RequestInit | undefined): Response {
  const body = JSON.parse(String(init?.body)) as Record<string, unknown>
  chats.push({ authorization: new Headers(init?.headers).get('authorization'), body })
  return sseResponse(kimiChatReply('still the same problem'))
}

function routeCrossProvider(
  route: { anthropic: AnthropicMock; chats: KimiChatRecord[] },
  input: RequestInfo | URL,
  init: RequestInit | undefined,
): Response | Promise<Response> {
  const href = requestHref(input)
  const [path] = href.split('?')
  if (path === CHAT_COMPLETIONS_URL) {
    return pushKimiChat(route.chats, init)
  }
  return route.anthropic.handle(input, init)
}

function installCrossProviderFetch(anthropic: AnthropicMock, chats: KimiChatRecord[]): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
      routeCrossProvider({ anthropic, chats }, input, init),
    ),
  )
}

async function seedBeforeKimi(
  app: AgentApp,
  anthropic: AnthropicMock,
  kimiChats: KimiChatRecord[],
): Promise<CrossSeed> {
  await selectAda(app, MODEL_A)
  const kimi = await accountKey(app, KIMI)
  const seeded = await seedUnfinished(app, anthropic, adaExpected())
  expect(kimiChats).toHaveLength(0)
  return { ...seeded, kimi }
}

async function continueOnKimi(app: AgentApp, seeded: CrossSeed): Promise<void> {
  const selection: SelectionBody = { provider: KIMI, account: seeded.kimi, model: KIMI_MODEL }
  await select(app, selection)
  await continueOnSelection({
    app,
    chatId: seeded.chatId,
    text: 'Continue this problem on the selected provider',
    selection,
  })
}

function assertKimiChats(chats: KimiChatRecord[], problemId: string): void {
  expect(chats.length).toBeGreaterThan(0)
  for (const request of chats) {
    expect(request.authorization).toBe(bearer(KIMI_ACCESS))
    expect(request.body.model).toBe(KIMI_MODEL)
    expectExcerpt(request.body, problemId)
  }
}

async function expectKimiSelection(app: AgentApp, kimi: string): Promise<void> {
  await expectSelection(app, { provider: KIMI, account: kimi, model: KIMI_MODEL })
}

async function assertKimiTookOver(takeover: KimiTakeover): Promise<void> {
  expect(takeover.anthropic.messages).toHaveLength(2)
  assertKimiChats(takeover.chats, takeover.seeded.problemId)
  await expectKimiSelection(takeover.app, takeover.seeded.kimi)
  await expectActiveProblem(takeover.app, takeover.seeded.chatId, takeover.seeded.problemId)
}

async function continuesAfterCrossProviderSwitch(): Promise<void> {
  const anthropic = anthropicSetupMock()
  const kimiChats: KimiChatRecord[] = []
  installCrossProviderFetch(anthropic, kimiChats)
  const app = await crossProviderApp()
  const seeded = await seedBeforeKimi(app, anthropic, kimiChats)
  await continueOnKimi(app, seeded)
  await assertKimiTookOver({ anthropic, chats: kimiChats, app, seeded })
}

export { continuesAfterAccountSwitch, continuesAfterCrossProviderSwitch, continuesAfterModelSwitch }
