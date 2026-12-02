import { expect } from 'vite-plus/test'

import type { AgentApp } from '../../src/index'
import {
  AnthropicMock,
  assistantReply,
  CHAT_CREDENTIAL,
  sseResponse,
  startChatStream,
} from '../chat/helpers'
import { postJson } from '../helpers'
import {
  appOver,
  closeAndUntrack,
  expiredKimiAccount,
  KIMI,
  kimiAccount,
  storeWithKimiAccount,
  tempPath,
  trackedStore,
} from '../kimi/harness'
import type { AuthCredentialStore } from '../kimi/harness'
import {
  expectKimiFingerprintHeaders,
  kimiChatReply,
  kimiTokenResponse,
  mockKimiEndpoints,
} from '../kimi/helpers'
import type { KimiCalls } from '../kimi/helpers'
import { USER_HI } from '../selection/harness'
import { expectDelta, expectDoneText } from '../sse'

async function expectChatTurn(
  app: AgentApp,
  text: string,
  reply: string,
  chatId?: string,
): Promise<Record<string, unknown> & { chatId: string }> {
  const chat = await startChatStream(app, text, chatId)
  await expectDelta(chat.events, reply)
  const done = await expectDoneText(chat.events, reply)
  return { ...done, chatId: chat.chatId }
}

function refreshChatSetup(): {
  app: AgentApp
  calls: KimiCalls
  store: AuthCredentialStore
} {
  const calls = mockKimiEndpoints({
    token: () => kimiTokenResponse('kimi-new-access', 'kimi-new-refresh'),
    chat: () => sseResponse(kimiChatReply('refreshed')),
  })
  const store = storeWithKimiAccount(expiredKimiAccount('kimi-old-access', 'kimi-old-refresh'))
  return { app: appOver(store), calls, store }
}

function expectFingerprintedBearerChats(calls: KimiCalls, access: string): void {
  expect(calls.chats).toHaveLength(1)
  for (const record of calls.chats) {
    expectKimiFingerprintHeaders(record)
    expect(record.headers.authorization).toBe(`Bearer ${access}`)
  }
}

function expectRefreshTokenRequest(calls: KimiCalls): void {
  expect(calls.tokens).toHaveLength(1)
  for (const record of calls.tokens) {
    expectKimiFingerprintHeaders(record)
    expect(record.body.grant_type).toBe('refresh_token')
    expect(record.body.refresh_token).toBe('kimi-old-refresh')
  }
}

function expectRotatedCredential(
  store: AuthCredentialStore,
  access: string,
  refresh: string,
): void {
  const [row] = store.listAuthCredentials(KIMI)
  if (row?.credential.type !== 'oauth') {
    throw new Error('expected a stored kimi oauth row')
  }
  expect(row.credential.access).toBe(access)
  expect(row.credential.refresh).toBe(refresh)
}

async function expectReloginStatus(app: AgentApp): Promise<void> {
  const status = await app.request('http://127.0.0.1/auth/status')
  const body = (await status.json()) as {
    accounts: unknown[]
    reLogin: { provider: string; cause: string }[]
    selection: unknown
  }
  expect(body.accounts).toEqual([])
  expect(body.selection).toBeNull()
  expect(body.reLogin).toHaveLength(1)
  const [entry] = body.reLogin
  expect(entry?.provider).toBe(KIMI)
  expect(entry?.cause).toBe('oauth_refresh_failed')
}

/**
 * One chat turn ('hi') through a fresh credential-store handle over the
 * same temp file — a simulated sidecar restart — closed and untracked
 * afterwards so the suite cleanup never double-closes the handle. Requires
 * the account to be seeded already (see `seedKimiAccount`).
 *
 * @returns {Promise<void>}
 */
async function expectRestartedKimiTurn(): Promise<void> {
  const store = trackedStore(tempPath())
  await expectChatTurn(appOver(store), USER_HI, 'hi')
  closeAndUntrack(store)
}

function expectStableDeviceIds(calls: KimiCalls): void {
  expect(calls.chats).toHaveLength(2)
  const deviceIds = calls.chats.map((record) => record.headers['x-msh-device-id'])
  expect(new Set(deviceIds).size).toBe(1)
}

function mockSwitchingEndpoints(): { anthropic: AnthropicMock; calls: KimiCalls } {
  const anthropic = new AnthropicMock({
    messages: () => sseResponse(assistantReply('Claude here')),
  })
  const calls = mockKimiEndpoints({
    chat: () => sseResponse(kimiChatReply('Kimi here')),
    other: (input, init) => anthropic.handle(input, init),
  })
  return { anthropic, calls }
}

function switchingStore(): AuthCredentialStore {
  const store = trackedStore(tempPath())
  store.upsertAuthCredential('anthropic', { ...CHAT_CREDENTIAL })
  store.upsertAuthCredential(KIMI, kimiAccount())
  return store
}

async function selectModel(
  app: AgentApp,
  selection: { provider: string; account: string; model: string },
): Promise<void> {
  const response = await postJson(app, '/auth/selection', selection)
  expect(response.status).toBe(204)
}

async function expectClaudeTurn(
  app: AgentApp,
  anthropic: AnthropicMock,
  calls: KimiCalls,
): Promise<string> {
  await selectModel(app, { provider: 'anthropic', account: 'oauth', model: 'claude-sonnet-5-5' })
  const done = await expectChatTurn(app, USER_HI, 'Claude here')
  expect(done).toMatchObject({ provider: 'anthropic', model: 'claude-sonnet-5-5' })
  expect(anthropic.messages).toHaveLength(1)
  expect(calls.chats).toHaveLength(0)
  return done.chatId
}

/**
 * Switches to Kimi on the same chat and checks attribution, fingerprint
 * headers, and no new Anthropic request. The sidecar assembles history
 * from the learning store (Claude turn already committed).
 *
 * @param {AgentApp} app - the in-process app.
 * @param {AnthropicMock} anthropic - the mocked Anthropic endpoint.
 * @param {KimiCalls} calls - the live recorded Kimi requests.
 * @param {string} chatId - the chat id from the Claude turn.
 * @returns {Promise<void>}
 */
async function expectKimiTurnAfterSwitch(
  app: AgentApp,
  anthropic: AnthropicMock,
  calls: KimiCalls,
  chatId: string,
): Promise<void> {
  await selectModel(app, { provider: KIMI, account: 'oauth', model: 'k3' })
  const done = await expectChatTurn(app, 'switch to kimi', 'Kimi here', chatId)
  expect(done).toMatchObject({ provider: KIMI, account: 'oauth', model: 'k3' })
  expect(anthropic.messages).toHaveLength(1)
  expectFingerprintedBearerChats(calls, 'kimi-access')
}

export {
  expectChatTurn,
  expectClaudeTurn,
  expectFingerprintedBearerChats,
  expectKimiTurnAfterSwitch,
  expectRefreshTokenRequest,
  expectReloginStatus,
  expectRestartedKimiTurn,
  expectRotatedCredential,
  expectStableDeviceIds,
  mockSwitchingEndpoints,
  refreshChatSetup,
  switchingStore,
}
