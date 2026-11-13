import { request } from 'node:http'

import { createCredentialStore } from '@moko/agent-auth'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createAgentApp } from '../src/index'
import {
  bootstrapResponse,
  completePasteLogin,
  CREDENTIAL_STORE_PATH_ENV,
  expectAccounts,
  mockAnthropicEndpoints,
  postJson,
  tokenResponse,
  useTempCredentialStore,
  type TempCredentialStore,
} from './helpers'
import {
  expectDoneAccount,
  expectError,
  expectEvent,
  expectPastePrompt,
  expectProgress,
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

afterEach(() => {
  vi.unstubAllGlobals()
  temp?.cleanup()
  temp = undefined
})

// Pins the credential store to a fresh temp file for the tests that need one.
function tempStore(): string {
  temp = useTempCredentialStore()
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
  email: 'ada@example.com',
  orgName: 'Example Org',
}

describe('POST /auth/login', () => {
  it('emits auth_url, then a done account event when the flow completes', async () => {
    tempStore()
    const calls = mockAnthropicEndpoints({
      token: () => tokenResponse('live-access', 'live-refresh'),
      bootstrap: () => bootstrapResponse(),
    })
    const app = createAgentApp()
    const stream = await startLoginStream(app)
    expectSseOk(stream.response)
    // pi notifies the authorize URL; the gui opens this in the system browser.
    // The manual-code prompt is raced in by pi; the sidecar surfaces it as a
    // paste event but the gui decides when to show the UI. Simulate the
    // browser completing login by pasting the authorization code.
    await completePasteLogin(app, stream.events, 'pasted-authorization-code')
    await expectProgress(stream.events, 'Exchanging')
    const account = await expectDoneAccount(stream.events, LOGGED_IN_ACCOUNT)
    // The account exposes only the public provider/type/identity fields —
    // no store row id or token expiry leaks to the gui.
    expect(account).toEqual(LOGGED_IN_ACCOUNT)
    // The bootstrap identity call went out with the fresh access token.
    expect(calls.bootstraps).toEqual(['Bearer live-access'])
    // The account persisted in the credential store.
    await expectAccounts(app, [account])
  })

  it('emits an error event when the token exchange fails', async () => {
    tempStore()
    mockAnthropicEndpoints({
      token: () =>
        new Response('internal error', { status: 500, headers: { 'content-type': 'text/plain' } }),
    })
    const app = createAgentApp()
    const stream = await startLoginStream(app)
    await completePasteLogin(app, stream.events, 'pasted-authorization-code')
    await expectEvent(stream.events, 'progress')
    await expectError(stream.events, 'Token exchange')
  })

  it('rejects a second concurrent login; paste feeds the pending prompt', async () => {
    tempStore()
    // Never let the token exchange settle; the first login stays in flight.
    const { promise: unsettled } = Promise.withResolvers<Response>()
    mockAnthropicEndpoints({ token: () => unsettled })
    const app = createAgentApp()

    const first = await startLoginStream(app)
    expect(first.response.status).toBe(200)
    await expectPastePrompt(first.events)

    const second = await app.request('http://127.0.0.1/auth/login', { method: 'POST' })
    expect(second.status).toBe(409)

    const pasteResponse = await postJson(app, '/auth/login/paste', { input: 'code' })
    expect(pasteResponse.status).toBe(204)
  })

  it('can be cancelled mid-flow', async () => {
    tempStore()
    const { promise: unsettled } = Promise.withResolvers<Response>()
    mockAnthropicEndpoints({ token: () => unsettled })
    const app = createAgentApp()

    const stream = await startLoginStream(app)
    await expectPastePrompt(stream.events)

    const cancel = await app.request('http://127.0.0.1/auth/login/cancel', { method: 'POST' })
    expect(cancel.status).toBe(204)
    await expectError(stream.events, 'cancelled')
  })
})

describe('POST /auth/login loopback redirect', () => {
  it('completes via the browser redirect, with the account on done', async () => {
    tempStore()
    const calls = mockAnthropicEndpoints({
      token: () => tokenResponse('loopback-access', 'loopback-refresh'),
      bootstrap: () => bootstrapResponse(),
    })
    const app = createAgentApp()
    const stream = await startLoginStream(app)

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
    await expectAccounts(app, [LOGGED_IN_ACCOUNT])
  })
})

describe('credential store persistence', () => {
  it('reports logged-out initially, then survives a sidecar restart', async () => {
    tempStore()
    mockAnthropicEndpoints({
      token: () => tokenResponse('live-access', 'live-refresh'),
      bootstrap: () => bootstrapResponse(),
    })
    const app = createAgentApp()
    await expectAccounts(app, [])

    const stream = await startLoginStream(app)
    await completePasteLogin(app, stream.events, 'pasted-authorization-code')
    await expectProgress(stream.events, 'Exchanging')
    const account = await expectDoneAccount(stream.events, LOGGED_IN_ACCOUNT)

    // Simulate a sidecar restart: a brand-new app over the same credential
    // store file reports the account with no login and no keychain involved.
    const restarted = createAgentApp()
    await expectAccounts(restarted, [account])
  })
})

describe('logout', () => {
  it('drops the provider accounts so status reports logged-out', async () => {
    tempStore()
    mockAnthropicEndpoints({
      token: () => tokenResponse('live-access', 'live-refresh'),
      bootstrap: () => bootstrapResponse(),
    })
    const app = createAgentApp()
    const stream = await startLoginStream(app)
    await completePasteLogin(app, stream.events, 'pasted-authorization-code')
    await expectProgress(stream.events, 'Exchanging')
    await expectDoneAccount(stream.events, LOGGED_IN_ACCOUNT)

    const logout = await app.request('http://127.0.0.1/auth/logout', { method: 'POST' })
    expect(logout.status).toBe(204)

    await expectAccounts(app, [])
  })
})

describe('environment override', () => {
  it('honors MOKO_CREDENTIAL_STORE_PATH for the database location', async () => {
    const { path, cleanup } = useTempCredentialStore({ suffix: 'moko-env-override-' })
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
      await expectAccounts(app, [{ provider: 'anthropic', type: 'oauth' }])
    } finally {
      cleanup()
    }
  })
})
