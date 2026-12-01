/**
 * Kimi chat turns at the sidecar HTTP seam (spec #21, ticket #28): the
 * vendored fingerprint + bearer headers with per-turn attribution, refresh
 * of expired tokens with persisted rotation, and a definitive refresh
 * failure soft-disabling the account into a re-login report. Kimi For
 * Coding API-key turns (ticket #78) run under the narrowed boundary: the
 * console key as bearer, no spoofed fingerprint identity, and a surfaced
 * error when the key is rejected.
 */

import { describe, expect, it } from 'vite-plus/test'

import { sseResponse, startChatStream } from './chat/helpers'
import { postJson } from './helpers'
import {
  expectChatTurn,
  expectFingerprintedBearerChats,
  expectRefreshTokenRequest,
  expectReloginStatus,
  expectRestartedKimiTurn,
  expectRotatedCredential,
  expectStableDeviceIds,
  refreshChatSetup,
} from './kimi-chat/scenarios'
import {
  appOver,
  expiredKimiAccount,
  freshKimiTempStore,
  KIMI,
  kimiAccount,
  seedKimiAccount,
  storeWithKimiAccount,
  tempPath,
  trackedStore,
  useKimiTempStore,
} from './kimi/harness'
import { expectKeyBearerChats, kimiChatReply, mockKimiEndpoints } from './kimi/helpers'
import { USER_HI } from './selection/harness'
import { expectEvent } from './sse'

/** A synthetic Kimi For Coding console key fixture (never a real key). */
const KIMI_CONSOLE_KEY = 'kimi-console-key-0123456789abcdef'

describe('kimi chat turns', () => {
  useKimiTempStore()

  it('sends fingerprint and bearer headers on chat requests and attributes the turn', async () => {
    await freshKimiTempStore('moko-kimi-chat-')
    const calls = mockKimiEndpoints({ chat: () => sseResponse(kimiChatReply('Hello from Kimi')) })
    const app = appOver(storeWithKimiAccount(kimiAccount()))
    const done = await expectChatTurn(app, USER_HI, 'Hello from Kimi')
    expect(done).toMatchObject({ provider: KIMI, account: 'oauth', model: 'k3' })
    expectFingerprintedBearerChats(calls, 'kimi-access')
  })

  it('refreshes an expired token before the provider call and persists the rotation', async () => {
    await freshKimiTempStore('moko-kimi-refresh-')
    const { app, calls, store } = refreshChatSetup()
    await expectChatTurn(app, USER_HI, 'refreshed')
    expectRefreshTokenRequest(calls)
    expectFingerprintedBearerChats(calls, 'kimi-new-access')
    expectRotatedCredential(store, 'kimi-new-access', 'kimi-new-refresh')
  })

  it('soft-disables the account and reports re-login when the refresh fails definitively', async () => {
    await freshKimiTempStore('moko-kimi-relogin-')
    mockKimiEndpoints({
      token: () =>
        Response.json(
          { error: 'invalid_grant', error_description: 'Refresh token expired' },
          { status: 400 },
        ),
    })
    const app = appOver(
      storeWithKimiAccount(expiredKimiAccount('kimi-dead-access', 'kimi-dead-refresh')),
    )
    const turn = await postJson(app, '/chat', { messages: USER_HI })
    expect(turn.status).toBe(401)
    await expectReloginStatus(app, 'Refresh token expired')
  })
})

describe('kimi device id across restarts', () => {
  useKimiTempStore()

  it('keeps the device id stable across sidecar restarts', async () => {
    await freshKimiTempStore('moko-kimi-restart-')
    const calls = mockKimiEndpoints({ chat: () => sseResponse(kimiChatReply('hi')) })
    seedKimiAccount()
    await expectRestartedKimiTurn()
    await expectRestartedKimiTurn()
    expectStableDeviceIds(calls)
  })
})

describe('kimi api key chat turns', () => {
  useKimiTempStore()

  it('sends the console key with no spoofed fingerprint identity', async () => {
    await freshKimiTempStore('moko-kimi-key-chat-')
    const calls = mockKimiEndpoints({ chat: () => sseResponse(kimiChatReply('Grounded answer')) })
    const store = trackedStore(tempPath())
    store.upsertAuthCredential(KIMI, { type: 'api_key', key: KIMI_CONSOLE_KEY })
    const app = appOver(store)
    const done = await expectChatTurn(app, USER_HI, 'Grounded answer')
    expect(done).toMatchObject({ provider: KIMI, model: 'k3' })
    expect(String(done.account)).toMatch(/^key:/u)
    expectKeyBearerChats(calls, KIMI_CONSOLE_KEY)
  })

  it('surfaces the rejection when the console key is invalid', async () => {
    await freshKimiTempStore('moko-kimi-key-rejected-')
    // The 401 body api.kimi.com returned live for an invalid console key.
    const calls = mockKimiEndpoints({
      chat: () =>
        Response.json(
          {
            message:
              'The API Key appears to be invalid or may have expired. Please verify your credentials and try again.',
            type: 'invalid_authentication_error',
          },
          { status: 401 },
        ),
    })
    const store = trackedStore(tempPath())
    store.upsertAuthCredential(KIMI, { type: 'api_key', key: KIMI_CONSOLE_KEY })
    const app = appOver(store)
    const { events } = await startChatStream(app, USER_HI)
    const failure = await expectEvent(events, 'error')
    const { message } = JSON.parse(failure.data) as { message: string }
    // The provider's own rejection, verbatim: an API key cannot be rotated,
    // so there is no refresh attempt, no internal credential-store row id,
    // no retry, no fallback, and no fabricated done event after this.
    expect(message).toContain('The API Key appears to be invalid or may have expired')
    expect(message).not.toContain('refresh')
    expect(message).not.toMatch(/credential row \d+/u)
    // The single rejected request is all Kimi saw, and it went out under
    // the truthful API-key identity.
    expectKeyBearerChats(calls, KIMI_CONSOLE_KEY)
  })
})
