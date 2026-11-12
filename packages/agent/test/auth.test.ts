import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createAgentApp } from '../src/index'
import { createSession } from '../src/session'

/**
 * Seam tests: the real Hono app in-process, pi's real OAuth flow driving a
 * real loopback callback server, and claude.ai / Anthropic HTTP mocked at
 * globalThis.fetch (token exchange + refresh both POST to the platform token
 * endpoint). pi internals are never tested.
 */

const TOKEN_URL = 'https://platform.claude.com/v1/oauth/token'

interface SseEvent {
  event: string
  data: string
}

/** Incremental SSE parser over a fetch-style Response body. */
async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<SseEvent> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      buffer += decoder.decode(value, { stream: true })
      let boundary = buffer.indexOf('\n\n')
      while (boundary !== -1) {
        const raw = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        const event = /^event: (.*)$/m.exec(raw)?.[1] ?? 'message'
        const data = raw
          .split('\n')
          .filter((line) => line.startsWith('data: '))
          .map((line) => line.slice(6))
          .join('\n')
        yield { event, data }
        boundary = buffer.indexOf('\n\n')
      }
    }
  } finally {
    reader.releaseLock()
  }
}

function mockAnthropicTokenEndpoint(handler: (body: Record<string, unknown>) => Response) {
  const calls: Record<string, unknown>[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url === TOKEN_URL) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>
        calls.push(body)
        return handler(body)
      }
      throw new Error(`unexpected fetch: ${url}`)
    }),
  )
  return calls
}

function tokenResponse(accessToken: string, refreshToken: string) {
  return new Response(
    JSON.stringify({ access_token: accessToken, refresh_token: refreshToken, expires_in: 3600 }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  )
}

const CREDENTIAL = {
  type: 'oauth',
  refresh: 'injected-refresh',
  access: 'injected-access',
  expires: Date.now() + 3_600_000,
} as const

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('POST /auth/login', () => {
  it('emits auth_url, then a done credential event when the flow completes', async () => {
    mockAnthropicTokenEndpoint(() => tokenResponse('live-access', 'live-refresh'))
    const app = createAgentApp()

    const response = await app.request('http://127.0.0.1/auth/login', { method: 'POST' })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/event-stream')
    const events = readSse(response.body as ReadableStream<Uint8Array>)

    // pi notifies the authorize URL; the gui opens this in the system browser.
    const authUrl = (await events.next()).value as SseEvent
    expect(authUrl.event).toBe('auth_url')
    const { url }: { url: string } = JSON.parse(authUrl.data)
    expect(url).toContain('https://claude.ai/oauth/authorize')
    expect(url).toContain('redirect_uri=')

    // The manual-code prompt is raced in by pi; the sidecar surfaces it as a
    // paste event but the gui decides when to show the UI.
    const paste = (await events.next()).value as SseEvent
    expect(paste.event).toBe('paste')

    // Simulate the browser completing login by pasting the authorization code.
    const pasteResponse = await app.request('http://127.0.0.1/auth/login/paste', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ input: 'pasted-authorization-code' }),
    })
    expect(pasteResponse.status).toBe(204)

    const progress = (await events.next()).value as SseEvent
    expect(progress.event).toBe('progress')
    const progressData: { message: string } = JSON.parse(progress.data)
    expect(progressData.message).toContain('Exchanging')

    const done = (await events.next()).value as SseEvent
    expect(done.event).toBe('done')
    const { credential }: { credential: Record<string, unknown> } = JSON.parse(done.data)
    expect(credential).toMatchObject({
      type: 'oauth',
      access: 'live-access',
      refresh: 'live-refresh',
    })
    expect(typeof credential.expires).toBe('number')

    // The login also persisted the credential in memory.
    const status = await app.request('http://127.0.0.1/auth/status')
    expect(await status.json()).toEqual({ authenticated: true, provider: 'anthropic' })
  })

  it('emits an error event when the token exchange fails', async () => {
    mockAnthropicTokenEndpoint(
      () =>
        new Response('internal error', { status: 500, headers: { 'content-type': 'text/plain' } }),
    )
    const app = createAgentApp()

    const response = await app.request('http://127.0.0.1/auth/login', { method: 'POST' })
    const events = readSse(response.body as ReadableStream<Uint8Array>)
    await events.next() // auth_url
    await events.next() // paste
    await app.request('http://127.0.0.1/auth/login/paste', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ input: 'pasted-authorization-code' }),
    })

    const progress = (await events.next()).value as SseEvent
    expect(progress.event).toBe('progress')
    const error = (await events.next()).value as SseEvent
    expect(error.event).toBe('error')
    const errorData: { message: string } = JSON.parse(error.data)
    expect(errorData.message).toContain('Token exchange')
  })

  it('rejects a second concurrent login; paste feeds the pending prompt', async () => {
    // Never let the token exchange settle; the first login stays in flight.
    mockAnthropicTokenEndpoint(() => new Promise<Response>(() => {}))
    const app = createAgentApp()

    const first = await app.request('http://127.0.0.1/auth/login', { method: 'POST' })
    expect(first.status).toBe(200)
    const events = readSse(first.body as ReadableStream<Uint8Array>)
    await events.next() // auth_url
    const pasteEvent = (await events.next()).value as SseEvent
    expect(pasteEvent.event).toBe('paste')

    const second = await app.request('http://127.0.0.1/auth/login', { method: 'POST' })
    expect(second.status).toBe(409)

    const pasteResponse = await app.request('http://127.0.0.1/auth/login/paste', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ input: 'code' }),
    })
    expect(pasteResponse.status).toBe(204)
  })
})

describe('session injection and status', () => {
  it('reports logged-out initially, logged-in after injection, rejects bad payloads', async () => {
    const app = createAgentApp()

    const initial = await app.request('http://127.0.0.1/auth/status')
    expect(await initial.json()).toEqual({ authenticated: false, provider: undefined })

    const bad = await app.request('http://127.0.0.1/auth/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'oauth' }),
    })
    expect(bad.status).toBe(400)

    const injection = await app.request('http://127.0.0.1/auth/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(CREDENTIAL),
    })
    expect(injection.status).toBe(204)

    const after = await app.request('http://127.0.0.1/auth/status')
    expect(await after.json()).toEqual({ authenticated: true, provider: 'anthropic' })
  })

  it('survives restart: a new app over the same injected credential reports logged-in', async () => {
    // No fetch mocking: status checks are local.
    const app = createAgentApp()
    await app.request('http://127.0.0.1/auth/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(CREDENTIAL),
    })
    // Simulate a sidecar restart with the gui re-injecting from the keychain.
    const restarted = createAgentApp()
    await restarted.request('http://127.0.0.1/auth/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(CREDENTIAL),
    })
    const status = await restarted.request('http://127.0.0.1/auth/status')
    expect(await status.json()).toEqual({ authenticated: true, provider: 'anthropic' })
  })
})

describe('logout', () => {
  it('drops the in-memory session so status reports logged-out', async () => {
    const app = createAgentApp()
    await app.request('http://127.0.0.1/auth/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(CREDENTIAL),
    })

    const logout = await app.request('http://127.0.0.1/auth/logout', { method: 'POST' })
    expect(logout.status).toBe(204)

    const status = await app.request('http://127.0.0.1/auth/status')
    expect(await status.json()).toEqual({ authenticated: false, provider: undefined })
  })
})

describe('rotation forwarding (GET /auth/rotations)', () => {
  it('forwards injections and deletes, and replays the current credential on connect', async () => {
    const app = createAgentApp()
    await app.request('http://127.0.0.1/auth/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(CREDENTIAL),
    })

    // Late subscriber gets the current credential replayed.
    const stream = await app.request('http://127.0.0.1/auth/rotations')
    const events = readSse(stream.body as ReadableStream<Uint8Array>)
    const replayed = (await events.next()).value as SseEvent
    expect(replayed.event).toBe('credential')
    expect(JSON.parse(replayed.data)).toMatchObject({ refresh: 'injected-refresh' })

    await app.request('http://127.0.0.1/auth/logout', { method: 'POST' })
    const deleted = (await events.next()).value as SseEvent
    expect(deleted.event).toBe('deleted')

    // Re-inject after logout → a fresh credential event.
    await app.request('http://127.0.0.1/auth/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...CREDENTIAL, refresh: 'reinjected-refresh' }),
    })
    const forwarded = (await events.next()).value as SseEvent
    expect(forwarded.event).toBe('credential')
    expect(JSON.parse(forwarded.data)).toMatchObject({ refresh: 'reinjected-refresh' })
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

    const stream = await app.request('http://127.0.0.1/auth/rotations')
    const events = readSse(stream.body as ReadableStream<Uint8Array>)
    await events.next() // replay of the injected credential

    // The mid-chat 401 recovery primitive: force a rotation regardless of
    // expiry; the store.modify hook persists it and forwards it here.
    const rotated = await session.forceRefresh()
    expect(rotated).toMatchObject({
      type: 'oauth',
      access: 'rotated-access',
      refresh: 'rotated-refresh',
    })
    expect(calls).toHaveLength(1)

    const forwarded = (await events.next()).value as SseEvent
    expect(forwarded.event).toBe('credential')
    expect(JSON.parse(forwarded.data)).toMatchObject({ refresh: 'rotated-refresh' })
  })
})
