/**
 * Kimi device-code login at the sidecar HTTP seam (spec #21, ticket #28):
 * the RFC 8628 user code + verification URI stream with account-id capture
 * from the access token claims, and the edge cases — cancellable poll,
 * fingerprint headers with a persisted device id, and the
 * unknown-provider rejection — all with Kimi's endpoints mocked.
 */

import { describe, expect, it } from 'vite-plus/test'

import { createAgentServer } from '../src/index'
import { postJson } from './helpers'
import { freshKimiTempStore, useKimiTempStore } from './kimi/harness'
import {
  deviceAuthorizationResponse,
  kimiJwt,
  kimiTokenResponse,
  mockKimiEndpoints,
  pendingTokenResponse,
} from './kimi/helpers'
import {
  expectDeviceCode,
  expectFingerprintedDeviceLogin,
  expectKimiLoginAccount,
  startKimiLogin,
} from './kimi/scenarios'
import { expectError, expectEvent } from './sse'

describe('kimi device-code login', () => {
  useKimiTempStore()

  it('streams the user code and completes when the poll succeeds', async () => {
    await freshKimiTempStore('moko-kimi-login-')
    const poll = [pendingTokenResponse(), kimiTokenResponse('kimi-access-1', 'kimi-refresh-1')]
    const calls = mockKimiEndpoints({
      deviceAuthorization: () => deviceAuthorizationResponse(),
      token: () => poll.shift() ?? kimiTokenResponse('kimi-access-1', 'kimi-refresh-1'),
    })
    const app = createAgentServer()
    const events = await startKimiLogin(app)
    await expectDeviceCode(events)
    await expectKimiLoginAccount(app, events, 'oauth')

    // The vendored fingerprint headers ride on every Kimi auth request,
    // and the device id in the headers is the persisted one.
    await expectFingerprintedDeviceLogin(calls)
  })

  it('captures the account id from the access token claims', async () => {
    await freshKimiTempStore('moko-kimi-identity-')
    const access = kimiJwt({ user_id: 'kimi-user-1', sub: 'kimi-sub-1' })
    mockKimiEndpoints({
      deviceAuthorization: () => deviceAuthorizationResponse(),
      token: () => kimiTokenResponse(access, 'kimi-refresh-1'),
    })
    const app = createAgentServer()
    const events = await startKimiLogin(app)
    await expectEvent(events, 'device_code')
    await expectKimiLoginAccount(app, events, 'account:kimi-user-1')
  })
})

describe('kimi device-code login edge cases', () => {
  useKimiTempStore()

  it('cancelling the login aborts the device poll', async () => {
    await freshKimiTempStore('moko-kimi-cancel-')
    // A long interval guarantees the cancel lands during the first wait.
    const calls = mockKimiEndpoints({
      deviceAuthorization: () => deviceAuthorizationResponse({ interval: 30 }),
      token: () => pendingTokenResponse(),
    })
    const app = createAgentServer()
    const events = await startKimiLogin(app)
    await expectEvent(events, 'device_code')
    const cancel = await postJson(app, '/auth/login/cancel', {})
    expect(cancel.status).toBe(204)
    await expectError(events, 'Login cancelled')
    expect(calls.tokens).toHaveLength(0)
  })

  it('rejects an unknown provider before streaming', async () => {
    await freshKimiTempStore('moko-kimi-unknown-')
    mockKimiEndpoints()
    const app = createAgentServer()
    const response = await postJson(app, '/auth/login', { provider: 'not-a-provider' })
    expect(response.status).toBe(404)
  })
})
