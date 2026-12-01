import { request } from 'node:http'

import { expect } from 'vite-plus/test'

import type { AgentApp } from '../../src/index'
import { CODEX_ACCOUNT } from '../codex/harness'
import { postJson } from '../helpers'
import type { OpenAiCodexCalls } from '../openai-codex/helpers'
import { DEVICE_VERIFICATION_URI } from '../openai-codex/helpers'
import { expectDoneAccount, expectEvent, expectSelect } from '../sse'
import type { SseEvent } from '../sse'

/**
 * Scenario drivers for pi's real Codex OAuth login flows (browser + device
 * code) against the mocked auth.openai.com: consuming the select/auth_url/
 * paste/device_code events, completing the loopback redirect, and asserting
 * the recorded endpoint requests.
 */

// The login-method select pi's Codex flow opens with, forwarded to the gui
// instead of being hardcoded.
const LOGIN_METHOD_OPTIONS = [
  { id: 'browser', label: 'Browser login (default)' },
  { id: 'device_code', label: 'Device code login (headless)' },
]

// Answers the pending login-method select with the given option id (the
// select event itself was already consumed by the caller's assertion).
async function pickLoginMethod(app: AgentApp, option: string): Promise<void> {
  const response = await postJson(app, '/auth/login/select', { option })
  expect(response.status).toBe(204)
}

// Consumes the login-method select (asserting the forwarded options) and
// answers it with the browser option.
async function chooseBrowserLogin(app: AgentApp, events: AsyncGenerator<SseEvent>): Promise<void> {
  await expectSelect(events, LOGIN_METHOD_OPTIONS)
  await pickLoginMethod(app, 'browser')
}

// Consumes the single `auth_url` event, asserting it points at the Codex
// authorize endpoint with pi's loopback redirect_uri, and returns the URL.
async function expectBrowserAuthUrl(events: AsyncGenerator<SseEvent>): Promise<string> {
  const authUrl = await expectEvent(events, 'auth_url')
  const { url } = JSON.parse(authUrl.data) as { url: string }
  expect(url).toContain('https://auth.openai.com/oauth/authorize')
  expect(url).toContain('redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback')
  return url
}

// Consumes the `paste` prompt pi races in alongside the loopback wait,
// completes the browser authorization with the given code, and asserts the
// terminal done account.
async function finishBrowserLogin(
  events: AsyncGenerator<SseEvent>,
  url: string,
  code: string,
): Promise<Record<string, unknown>> {
  await expectEvent(events, 'paste')
  await completeCodexLoopbackRedirect(url, code)
  return expectDoneAccount(events, CODEX_ACCOUNT)
}

// Issues a real GET against pi's loopback callback server, bypassing the
// global fetch mock (which only knows the provider endpoints).
async function getLoopback(url: URL): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>()
  const req = request(url, (res) => {
    res.resume()
    res.on('end', resolve)
  })
  req.on('error', reject)
  req.end()
  await promise
}

// Simulates the browser half of the flow: the caller already consumed the
// single `auth_url` event pi emitted (asserting its URL), so this redirects
// to that URL's loopback redirect_uri carrying a code and the PKCE state, as
// auth.openai.com would after the user authorizes.
async function completeCodexLoopbackRedirect(url: string, code: string): Promise<void> {
  const authorize = new URL(url)
  const redirect = new URL(authorize.searchParams.get('redirect_uri') ?? 'http://invalid')
  redirect.searchParams.set('code', code)
  redirect.searchParams.set('state', authorize.searchParams.get('state') ?? '')
  await getLoopback(redirect)
}

// Consumes the device flow's `device_code` event, asserting the announced
// user code, verification page, and poll timing.
async function expectCodexDeviceCode(events: AsyncGenerator<SseEvent>): Promise<void> {
  const deviceCode = await expectEvent(events, 'device_code')
  expect(JSON.parse(deviceCode.data)).toEqual({
    userCode: 'WXYZ-1234',
    verificationUri: DEVICE_VERIFICATION_URI,
    intervalSeconds: 1,
    expiresInSeconds: 15 * 60,
  })
}

// Asserts the recorded device-flow requests: the usercode call, the polls
// (kept polling through the pending 403 until authorization), and the token
// exchange carrying the device authorization code.
function expectDeviceFlowRequests(
  calls: OpenAiCodexCalls,
  tokenFields: Record<string, unknown>,
): void {
  expect(calls.usercodes[0]).toMatchObject({ client_id: expect.any(String) })
  expect(calls.devicePolls).toHaveLength(2)
  expect(calls.devicePolls[0]).toEqual({
    device_auth_id: 'device-auth-1',
    user_code: 'WXYZ-1234',
  })
  expect(calls.tokens[0]).toMatchObject(tokenFields)
}

export {
  chooseBrowserLogin,
  completeCodexLoopbackRedirect,
  expectBrowserAuthUrl,
  expectCodexDeviceCode,
  expectDeviceFlowRequests,
  finishBrowserLogin,
  pickLoginMethod,
}
