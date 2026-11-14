/**
 * Scenario drivers for the Kimi chat-turn and provider-switching suites
 * (spec #21, ticket #28), on top of kimi-harness.ts's fixture lifecycle and
 * kimi-helpers.ts's mocked endpoints.
 */

import { expect } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import {
  AnthropicMock,
  assistantReply,
  CHAT_CREDENTIAL,
  sseResponse,
  startChatStream,
} from './chat-helpers'
import { postJson } from './helpers'
import {
  appOver,
  closeAndUntrack,
  expiredKimiAccount,
  KIMI,
  kimiAccount,
  storeWithKimiAccount,
  tempPath,
  trackedStore,
} from './kimi-harness'
import type { AuthCredentialStore } from './kimi-harness'
import {
  expectKimiFingerprintHeaders,
  kimiChatReply,
  kimiTokenResponse,
  mockKimiEndpoints,
} from './kimi-helpers'
import type { KimiCalls } from './kimi-helpers'
import { USER_HI } from './selection-harness'
import { expectDelta, expectDoneText } from './sse'

/**
 * Runs one chat turn on the app's active selection, asserting the canned
 * reply arrives as a delta then as the done text.
 *
 * @param {AgentApp} app - the in-process app.
 * @param {unknown} messages - the conversation messages.
 * @param {string} reply - the canned reply text.
 * @returns {Promise<Record<string, unknown>>} the done event payload.
 */
async function expectChatTurn(
  app: AgentApp,
  messages: unknown,
  reply: string,
): Promise<Record<string, unknown>> {
  const { events } = await startChatStream(app, messages)
  await expectDelta(events, reply)
  return expectDoneText(events, reply)
}

/**
 * Sets up the expired-token refresh scenario: an app over a store seeded
 * with an expired Kimi account, plus mocked endpoints whose token endpoint
 * rotates the tokens and whose chat endpoint replies 'refreshed'.
 *
 * @returns {{ app: AgentApp; calls: KimiCalls; store: AuthCredentialStore }}
 *   the app, the live recorded requests, and the seeded store.
 */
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

/**
 * Asserts every recorded Kimi chat request carried the fingerprint headers
 * and the bearer token for `access`.
 *
 * @param {KimiCalls} calls - the live recorded requests.
 * @param {string} access - the expected bearer access token.
 * @returns {void}
 */
function expectFingerprintedBearerChats(calls: KimiCalls, access: string): void {
  expect(calls.chats).toHaveLength(1)
  for (const record of calls.chats) {
    expectKimiFingerprintHeaders(record)
    expect(record.headers.authorization).toBe(`Bearer ${access}`)
  }
}

/**
 * Asserts the single recorded token request was a refresh of the old
 * refresh token, fingerprint headers included.
 *
 * @param {KimiCalls} calls - the live recorded requests.
 * @returns {void}
 */
function expectRefreshTokenRequest(calls: KimiCalls): void {
  expect(calls.tokens).toHaveLength(1)
  for (const record of calls.tokens) {
    expectKimiFingerprintHeaders(record)
    expect(record.body.grant_type).toBe('refresh_token')
    expect(record.body.refresh_token).toBe('kimi-old-refresh')
  }
}

/**
 * Asserts the stored Kimi OAuth row carries exactly the rotated tokens.
 *
 * @param {AuthCredentialStore} store - the credential store.
 * @param {string} access - the expected rotated access token.
 * @param {string} refresh - the expected rotated refresh token.
 * @returns {void}
 */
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

/**
 * Asserts `/auth/status` reports no accounts, no selection, and one re-login
 * entry for Kimi whose cause mentions the provider's error description.
 *
 * @param {AgentApp} app - the in-process app.
 * @param {string} cause - the expected re-login cause fragment.
 * @returns {Promise<void>}
 */
async function expectReloginStatus(app: AgentApp, cause: string): Promise<void> {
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
  expect(entry?.cause).toContain(cause)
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

/**
 * Asserts every recorded chat turn used one stable device id.
 *
 * @param {KimiCalls} calls - the live recorded requests.
 * @returns {void}
 */
function expectStableDeviceIds(calls: KimiCalls): void {
  expect(calls.chats).toHaveLength(2)
  const deviceIds = calls.chats.map((record) => record.headers['x-msh-device-id'])
  expect(new Set(deviceIds).size).toBe(1)
}

/**
 * Mocks the Anthropic messages endpoint plus every Kimi endpoint for the
 * two-provider switching suite; unmatched URLs fail the test.
 *
 * @returns {{ anthropic: AnthropicMock; calls: KimiCalls }} both mocks' live
 *   recorded requests.
 */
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

/**
 * Seeds the temp store with one Anthropic and one Kimi account.
 *
 * @returns {AuthCredentialStore} the tracked seeded store.
 */
function switchingStore(): AuthCredentialStore {
  const store = trackedStore(tempPath())
  store.upsertAuthCredential('anthropic', { ...CHAT_CREDENTIAL })
  store.upsertAuthCredential(KIMI, kimiAccount())
  return store
}

/**
 * Posts a model selection, expecting the 204 ack.
 *
 * @param {AgentApp} app - the in-process app.
 * @param {{ provider: string; account: string; model: string }} selection -
 *   the selection triple.
 * @returns {Promise<void>}
 */
async function selectModel(
  app: AgentApp,
  selection: { provider: string; account: string; model: string },
): Promise<void> {
  const response = await postJson(app, '/auth/selection', selection)
  expect(response.status).toBe(204)
}

/**
 * Selects Claude and runs one turn, attributing it to the Claude selection
 * while Kimi sees no chat request.
 *
 * @param {AgentApp} app - the in-process app.
 * @param {AnthropicMock} anthropic - the mocked Anthropic endpoint.
 * @param {KimiCalls} calls - the live recorded Kimi requests.
 * @returns {Promise<void>}
 */
async function expectClaudeTurn(
  app: AgentApp,
  anthropic: AnthropicMock,
  calls: KimiCalls,
): Promise<void> {
  await selectModel(app, { provider: 'anthropic', account: 'oauth', model: 'claude-sonnet-5-5' })
  const done = await expectChatTurn(app, USER_HI, 'Claude here')
  expect(done).toMatchObject({ provider: 'anthropic', model: 'claude-sonnet-5-5' })
  expect(anthropic.messages).toHaveLength(1)
  expect(calls.chats).toHaveLength(0)
}

/**
 * The second-turn conversation: turn one's attributed Claude reply, then a
 * follow-up asking to switch.
 *
 * @returns {unknown[]} the conversation messages.
 */
function switchConversation(): unknown[] {
  return [
    ...USER_HI,
    {
      role: 'assistant',
      content: 'Claude here',
      provider: 'anthropic',
      model: 'claude-sonnet-5-5',
    },
    { role: 'user', content: 'switch to kimi' },
  ]
}

/**
 * Switches the selection to Kimi and runs the follow-up turn, attributing
 * it to the Kimi selection with the fingerprint + bearer headers, while
 * Anthropic sees no new request.
 *
 * @param {AgentApp} app - the in-process app.
 * @param {AnthropicMock} anthropic - the mocked Anthropic endpoint.
 * @param {KimiCalls} calls - the live recorded Kimi requests.
 * @returns {Promise<void>}
 */
async function expectKimiTurnAfterSwitch(
  app: AgentApp,
  anthropic: AnthropicMock,
  calls: KimiCalls,
): Promise<void> {
  await selectModel(app, { provider: KIMI, account: 'oauth', model: 'k3' })
  const done = await expectChatTurn(app, switchConversation(), 'Kimi here')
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
