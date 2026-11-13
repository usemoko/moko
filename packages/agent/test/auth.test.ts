import { request } from 'node:http'

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createAgentApp } from '../src/index'
import { createSession } from '../src/session'
import {
  completePasteLogin,
  CREDENTIAL,
  expectStatus,
  injectCredential,
  mockAnthropicTokenEndpoint,
  postJson,
  tokenResponse,
} from './helpers'
import {
  expectCredentialData,
  expectDoneCredential,
  expectError,
  expectEvent,
  expectPastePrompt,
  expectProgress,
  expectSseOk,
  openRotationsStream,
  startLoginStream,
} from './sse'
import type { SseEvent } from './sse'

/**
 * Seam tests: the real Hono app in-process, pi's real OAuth flow driving a
 * real loopback callback server, and claude.ai / Anthropic HTTP mocked at
 * globalThis.fetch (token exchange + refresh both POST to the platform token
 * endpoint). pi internals are never tested.
 */

afterEach(() => {
  vi.unstubAllGlobals()
})

// Issues a real GET against pi's loopback callback server, bypassing the
// global fetch mock (which only knows the platform token endpoint).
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

describe('POST /auth/login', () => {
  it('emits auth_url, then a done credential event when the flow completes', async () => {
    mockAnthropicTokenEndpoint(() => tokenResponse('live-access', 'live-refresh'))
    const app = createAgentApp()
    const stream = await startLoginStream(app)
    expectSseOk(stream.response)
    // pi notifies the authorize URL; the gui opens this in the system browser.
    // The manual-code prompt is raced in by pi; the sidecar surfaces it as a
    // paste event but the gui decides when to show the UI. Simulate the
    // browser completing login by pasting the authorization code.
    await completePasteLogin(app, stream.events, 'pasted-authorization-code')
    await expectProgress(stream.events, 'Exchanging')
    await expectDoneCredential(stream.events, {
      type: 'oauth',
      access: 'live-access',
      refresh: 'live-refresh',
    })
    // The login also persisted the credential in memory.
    await expectStatus(app, true)
  })

  it('emits an error event when the token exchange fails', async () => {
    mockAnthropicTokenEndpoint(
      () =>
        new Response('internal error', { status: 500, headers: { 'content-type': 'text/plain' } }),
    )
    const app = createAgentApp()
    const stream = await startLoginStream(app)
    await completePasteLogin(app, stream.events, 'pasted-authorization-code')
    await expectEvent(stream.events, 'progress')
    await expectError(stream.events, 'Token exchange')
  })

  it('rejects a second concurrent login; paste feeds the pending prompt', async () => {
    // Never let the token exchange settle; the first login stays in flight.
    const { promise: unsettled } = Promise.withResolvers<Response>()
    mockAnthropicTokenEndpoint(() => unsettled)
    const app = createAgentApp()

    const first = await startLoginStream(app)
    expect(first.response.status).toBe(200)
    await expectPastePrompt(first.events)

    const second = await app.request('http://127.0.0.1/auth/login', { method: 'POST' })
    expect(second.status).toBe(409)

    const pasteResponse = await postJson(app, '/auth/login/paste', { input: 'code' })
    expect(pasteResponse.status).toBe(204)
  })
})

describe('POST /auth/login loopback redirect', () => {
  it('completes via the browser redirect, with the credential on done', async () => {
    const calls = mockAnthropicTokenEndpoint(() =>
      tokenResponse('loopback-access', 'loopback-refresh'),
    )
    const app = createAgentApp()
    const stream = await startLoginStream(app)

    // pi's real loopback callback server is already listening; the mocked
    // authorize redirect "browser" completes it (token exchange stays mocked).
    await completeLoopbackRedirect(stream.events, 'loopback-authorization-code')

    // pi races the manual-code prompt in alongside the loopback wait; it is
    // cancelled once the callback wins.
    await expectEvent(stream.events, 'paste')
    await expectProgress(stream.events, 'Exchanging')
    await expectDoneCredential(stream.events, {
      type: 'oauth',
      access: 'loopback-access',
      refresh: 'loopback-refresh',
    })
    expect(calls[0]).toMatchObject({
      grant_type: 'authorization_code',
      code: 'loopback-authorization-code',
    })
    await expectStatus(app, true)
  })
})

describe('session injection and status', () => {
  it('reports logged-out initially, logged-in after injection, rejects bad payloads', async () => {
    const app = createAgentApp()

    await expectStatus(app, false)

    const bad = await injectCredential(app, { type: 'oauth' })
    expect(bad.status).toBe(400)

    const injection = await injectCredential(app, CREDENTIAL)
    expect(injection.status).toBe(204)

    await expectStatus(app, true)
  })

  it('survives restart: a new app over the same injected credential reports logged-in', async () => {
    // No fetch mocking: status checks are local.
    const app = createAgentApp()
    await injectCredential(app, CREDENTIAL)
    // Simulate a sidecar restart with the gui re-injecting from the keychain.
    const restarted = createAgentApp()
    await injectCredential(restarted, CREDENTIAL)
    await expectStatus(restarted, true)
  })
})

describe('logout', () => {
  it('drops the in-memory session so status reports logged-out', async () => {
    const app = createAgentApp()
    await injectCredential(app, CREDENTIAL)

    const logout = await app.request('http://127.0.0.1/auth/logout', { method: 'POST' })
    expect(logout.status).toBe(204)

    await expectStatus(app, false)
  })
})

describe('rotation forwarding (GET /auth/rotations)', () => {
  it('forwards injections and deletes, and replays the current credential on connect', async () => {
    const app = createAgentApp()
    await injectCredential(app, CREDENTIAL)

    // Late subscriber gets the current credential replayed.
    const events = await openRotationsStream(app)
    await expectCredentialData(events, { refresh: 'injected-refresh' })

    await app.request('http://127.0.0.1/auth/logout', { method: 'POST' })
    await expectEvent(events, 'deleted')

    // Re-inject after logout → a fresh credential event.
    await injectCredential(app, { ...CREDENTIAL, refresh: 'reinjected-refresh' })
    await expectCredentialData(events, { refresh: 'reinjected-refresh' })
  })

  it('forceRefresh rotates the refresh token and forwards the rotation', async () => {
    const calls = mockAnthropicTokenEndpoint((body) => {
      expect(body.grant_type).toBe('refresh_token')
      expect(body.refresh_token).toBe('injected-refresh')
      return tokenResponse('rotated-access', 'rotated-refresh')
    })
    const session = createSession()
    const app = createAgentApp({ session })
    await session.injectCredential(CREDENTIAL)

    const events = await openRotationsStream(app)
    // The replay of the injected credential.
    await expectEvent(events, 'credential')

    // The mid-chat 401 recovery primitive: force a rotation regardless of
    // expiry; the store.modify hook persists it and forwards it here.
    const rotated = await session.forceRefresh()
    expect(rotated).toMatchObject({
      type: 'oauth',
      access: 'rotated-access',
      refresh: 'rotated-refresh',
    })
    expect(calls).toHaveLength(1)

    await expectCredentialData(events, { refresh: 'rotated-refresh' })
  })
})
