import { request } from 'node:http'

import { createCredentialStore } from '@moko/agent-auth'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createAgentApp } from '../src/index'
import type { AgentApp } from '../src/index'
import {
  answerLoginSelect,
  bootstrapResponse,
  completePasteLogin,
  createTempCredentialStore,
  CREDENTIAL_STORE_PATH_ENV,
  expectAccounts,
  mockAnthropicEndpoints,
  postJson,
  tokenResponse,
} from './helpers'
import type { AnthropicEndpointCalls, TempCredentialStore } from './helpers'
import {
  expectDoneAccount,
  expectError,
  expectEvent,
  expectPastePrompt,
  expectProgress,
  expectSelect,
  expectSseOk,
  startLoginStream,
} from './sse'
import type { SseEvent } from './sse'

/**
 * Seam tests: the real Hono app in-process over a temp-file credential
 * store, pi's real OAuth flow driving a real loopback callback server, and
 * claude.ai / Anthropic HTTP mocked at globalThis.fetch (token exchange,
 * bootstrap identity, and refresh all hit the mocked endpoints). pi
 * internals and store tables are never touched directly.
 */

let temp = undefined as TempCredentialStore | undefined

afterEach(async () => {
  vi.unstubAllGlobals()
  await temp?.cleanup()
  temp = undefined
})

// Pins the credential store to a fresh temp file for the tests that need one.
async function tempStore(): Promise<string> {
  temp = await createTempCredentialStore()
  return temp.path
}

// Issues a real GET against pi's loopback callback server, bypassing the
// global fetch mock (which only knows the Anthropic endpoints).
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

// Simulates the browser half of the flow: reads the authorize URL event,
// then redirects to its loopback redirect_uri carrying a code and the PKCE
// state, as claude.ai would after the user authorizes.
async function completeLoopbackRedirect(
  events: AsyncGenerator<SseEvent>,
  code: string,
): Promise<void> {
  const authUrl = await expectEvent(events, 'auth_url')
  const { url } = JSON.parse(authUrl.data) as { url: string }
  const authorize = new URL(url)
  const redirect = new URL(authorize.searchParams.get('redirect_uri') ?? 'http://invalid')
  redirect.searchParams.set('code', code)
  redirect.searchParams.set('state', authorize.searchParams.get('state') ?? '')
  await getLoopback(redirect)
}

const LOGGED_IN_ACCOUNT = {
  provider: 'anthropic',
  type: 'oauth',
  key: 'email:ada@example.com|org:org-uuid-1',
  email: 'ada@example.com',
  orgName: 'Example Org',
}

// The default active selection with exactly one account: that account plus
// the provider's first catalog model (the generated registry's order).
const DEFAULT_SELECTION = {
  provider: 'anthropic',
  account: LOGGED_IN_ACCOUNT.key,
  model: 'claude-fable-5',
}

// A fresh temp store plus an app whose token exchange and bootstrap identity
// calls are mocked to succeed.
async function appWithMockedLogin(
  access = 'live-access',
  refresh = 'live-refresh',
): Promise<{ app: AgentApp; calls: AnthropicEndpointCalls }> {
  await tempStore()
  const calls = mockAnthropicEndpoints({
    token: () => tokenResponse(access, refresh),
    bootstrap: () => bootstrapResponse(),
  })
  return { app: createAgentApp(), calls }
}

// Drives a full successful paste login through to the done account event.
async function loginToDone(app: AgentApp) {
  const stream = await startLoginStream(app)
  await completePasteLogin(app, stream.events, 'pasted-authorization-code')
  await expectProgress(stream.events, 'Exchanging')
  const account = await expectDoneAccount(stream.events, LOGGED_IN_ACCOUNT)
  return { stream, account }
}

async function emitsDoneAccountOnCompletion(): Promise<void> {
  const { app, calls } = await appWithMockedLogin()
  const { stream, account } = await loginToDone(app)
  expectSseOk(stream.response)
  // The account exposes only the public provider/type/identity fields —
  // no store row id or token expiry leaks to the gui.
  expect(account).toEqual(LOGGED_IN_ACCOUNT)
  // The bootstrap identity call went out with the fresh access token.
  expect(calls.bootstraps).toEqual(['Bearer live-access'])
  // The account persisted in the credential store, with the single-account
  // default selection resolved for it.
  await expectAccounts(app, [account], DEFAULT_SELECTION)
}

async function emitsErrorOnTokenExchangeFailure(): Promise<void> {
  await tempStore()
  mockAnthropicEndpoints({
    token: () =>
      new Response('internal error', { status: 500, headers: { 'content-type': 'text/plain' } }),
  })
  const app = createAgentApp()
  const stream = await startLoginStream(app)
  await completePasteLogin(app, stream.events, 'pasted-authorization-code')
  await expectEvent(stream.events, 'progress')
  await expectError(stream.events, 'Token exchange')
}

// Mocks the token exchange so it never settles; a login stays in flight.
function mockUnsettledTokenExchange(): void {
  const { promise: unsettled } = Promise.withResolvers<Response>()
  mockAnthropicEndpoints({ token: () => unsettled })
}

async function rejectsSecondConcurrentLogin(): Promise<void> {
  await tempStore()
  mockUnsettledTokenExchange()
  const app = createAgentApp()

  const first = await startLoginStream(app)
  expect(first.response.status).toBe(200)

  const second = await app.request('http://127.0.0.1/auth/login', { method: 'POST' })
  expect(second.status).toBe(409)

  // pi prompts the login-method select once; answerLoginSelect consumes that
  // single event and posts the picked option.
  await answerLoginSelect(app, first.events, 'browser')
  await expectPastePrompt(first.events)
  const pasteResponse = await postJson(app, '/auth/login/paste', { input: 'code' })
  expect(pasteResponse.status).toBe(204)
}

async function cancelsMidFlow(): Promise<void> {
  await tempStore()
  mockUnsettledTokenExchange()
  const app = createAgentApp()

  const stream = await startLoginStream(app)
  await answerLoginSelect(app, stream.events, 'browser')
  await expectPastePrompt(stream.events)

  const cancel = await app.request('http://127.0.0.1/auth/login/cancel', { method: 'POST' })
  expect(cancel.status).toBe(204)
  await expectError(stream.events, 'cancelled')
}

describe('POST /auth/login', () => {
  it(
    'emits auth_url, then a done account event when the flow completes',
    emitsDoneAccountOnCompletion,
  )
  it('emits an error event when the token exchange fails', emitsErrorOnTokenExchangeFailure)
  it(
    'rejects a second concurrent login; paste feeds the pending prompt',
    rejectsSecondConcurrentLogin,
  )
  it('can be cancelled mid-flow', cancelsMidFlow)
  it('forwards the login-method select with the browser/copy-code options', async () => {
    await tempStore()
    mockUnsettledTokenExchange()
    const app = createAgentApp()

    const stream = await startLoginStream(app)
    const select = await expectSelect(stream.events, [
      { id: 'browser', label: 'Browser login (default)' },
      { id: 'copy_code', label: 'Copy code login (headless)' },
    ])
    const { message } = JSON.parse(select.data) as { message: string }
    expect(message).toContain('Anthropic')
    await app.request('http://127.0.0.1/auth/login/cancel', { method: 'POST' })
    await expectError(stream.events, 'cancelled')
  })
  it('rejects a login without a provider or with an unknown provider', async () => {
    await tempStore()
    const app = createAgentApp()

    const missing = await app.request('http://127.0.0.1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    expect(missing.status).toBe(400)

    const unknown = await startLoginStream(app, 'not-a-provider')
    expect(unknown.response.status).toBe(404)
  })
})

describe('POST /auth/login loopback redirect', () => {
  it('completes via the browser redirect, with the account on done', async () => {
    await tempStore()
    const calls = mockAnthropicEndpoints({
      token: () => tokenResponse('loopback-access', 'loopback-refresh'),
      bootstrap: () => bootstrapResponse(),
    })
    const app = createAgentApp()
    const stream = await startLoginStream(app)

    // The flow opens with the forwarded login-method select; the browser
    // choice starts pi's real loopback callback server.
    await answerLoginSelect(app, stream.events, 'browser')

    // pi's real loopback callback server is already listening; the mocked
    // authorize redirect "browser" completes it (token exchange stays mocked).
    await completeLoopbackRedirect(stream.events, 'loopback-authorization-code')

    // pi races the manual-code prompt in alongside the loopback wait; it is
    // cancelled once the callback wins.
    await expectEvent(stream.events, 'paste')
    await expectProgress(stream.events, 'Exchanging')
    await expectDoneAccount(stream.events, LOGGED_IN_ACCOUNT)
    expect(calls.tokens[0]).toMatchObject({
      grant_type: 'authorization_code',
      code: 'loopback-authorization-code',
    })
    await expectAccounts(app, [LOGGED_IN_ACCOUNT], DEFAULT_SELECTION)
  })
})

describe('credential store persistence', () => {
  it('reports logged-out initially, then survives a sidecar restart', async () => {
    const { app } = await appWithMockedLogin()
    await expectAccounts(app, [])

    const { account } = await loginToDone(app)

    // Simulate a sidecar restart: a brand-new app over the same credential
    // store file reports the account with no login and no keychain involved.
    const restarted = createAgentApp()
    await expectAccounts(restarted, [account], DEFAULT_SELECTION)
  })
})

describe('logout', () => {
  it('drops the provider accounts so status reports logged-out', async () => {
    const { app } = await appWithMockedLogin()
    await loginToDone(app)

    const logout = await postJson(app, '/auth/logout', { provider: 'anthropic' })
    expect(logout.status).toBe(204)

    await expectAccounts(app, [])
  })
})

describe('environment override', () => {
  it('honors MOKO_CREDENTIAL_STORE_PATH for the database location', async () => {
    const { path, cleanup } = await createTempCredentialStore({ suffix: 'moko-env-override-' })
    try {
      expect(process.env[CREDENTIAL_STORE_PATH_ENV]).toBe(path)
      const store = createCredentialStore()
      const [row] = store.upsertAuthCredential('anthropic', {
        type: 'oauth',
        refresh: 'r',
        access: 'a',
        expires: Date.now() + 60_000,
      })
      store.close()
      expect(row?.provider).toBe('anthropic')

      // The same path through the sidecar's default session sees the row.
      const app = createAgentApp()
      await expectAccounts(app, [{ provider: 'anthropic', type: 'oauth', key: 'oauth' }], {
        provider: 'anthropic',
        account: 'oauth',
        model: 'claude-fable-5',
      })
    } finally {
      await cleanup()
    }
  })
})
