/**
 * Kimi chat turns at the sidecar HTTP seam (spec #21, ticket #28): the
 * vendored fingerprint + bearer headers with per-turn attribution, refresh
 * of expired tokens with persisted rotation, and a definitive refresh
 * failure soft-disabling the account into a re-login report.
 */

import { describe, expect, it } from 'vite-plus/test'

import { sseResponse } from './chat/helpers'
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
  useKimiTempStore,
} from './kimi/harness'
import { kimiChatReply, mockKimiEndpoints } from './kimi/helpers'
import { USER_HI } from './selection/harness'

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
