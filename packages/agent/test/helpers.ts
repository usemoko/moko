import { expect, vi } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import { expectEvent } from './sse'
import type { SseEvent } from './sse'

/**
 * Driving helpers for the agent auth tests: fetch mocks for the Anthropic
 * token endpoint, credential payloads, and small request/assertion helpers
 * shared by the login, injection, logout, and rotation tests.
 */

const TOKEN_URL = 'https://platform.claude.com/v1/oauth/token'

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input
  }
  return input instanceof URL ? input.href : input.url
}

/**
 * Mocks globalThis.fetch so token requests to the platform token endpoint are
 * handled locally; every other URL fails the test.
 *
 * @param {(body: Record<string, unknown>) => Response | Promise<Response>} handler -
 *   produces the token endpoint response for each request body.
 * @returns {Record<string, unknown>[]} the request bodies seen, live.
 */
function mockAnthropicTokenEndpoint(
  handler: (body: Record<string, unknown>) => Response | Promise<Response>,
): Record<string, unknown>[] {
  const calls: Record<string, unknown>[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit): Response | Promise<Response> => {
      const url = requestUrl(input)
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

/**
 * A successful token endpoint response.
 *
 * @param {string} accessToken - the access token to return.
 * @param {string} refreshToken - the refresh token to return.
 * @returns {Response} the JSON token response.
 */
function tokenResponse(accessToken: string, refreshToken: string): Response {
  return Response.json(
    { access_token: accessToken, refresh_token: refreshToken, expires_in: 3600 },
    { status: 200 },
  )
}

/** A valid injected credential (fresh expiry). */
const CREDENTIAL = {
  type: 'oauth',
  refresh: 'injected-refresh',
  access: 'injected-access',
  expires: Date.now() + 3_600_000,
} as const

/**
 * POSTs a JSON body to a sidecar route.
 *
 * @param {AgentApp} app - the in-process app.
 * @param {string} path - the route path.
 * @param {unknown} body - the JSON body.
 * @returns {Promise<Response>} the route response.
 */
function postJson(app: AgentApp, path: string, body: unknown): Promise<Response> {
  return app.request(`http://127.0.0.1${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

/**
 * POSTs a credential to `/auth/session` (the gui's keychain-restore injection).
 *
 * @param {AgentApp} app - the in-process app.
 * @param {unknown} credential - the credential payload.
 * @returns {Promise<Response>} the route response.
 */
function injectCredential(app: AgentApp, credential: unknown): Promise<Response> {
  return postJson(app, '/auth/session', credential)
}

/**
 * Asserts `/auth/status` reports the expected authentication state.
 *
 * @param {AgentApp} app - the in-process app.
 * @param {boolean} authenticated - the expected authenticated flag.
 * @returns {Promise<void>}
 */
async function expectStatus(app: AgentApp, authenticated: boolean): Promise<void> {
  const status = await app.request('http://127.0.0.1/auth/status')
  expect(await status.json()).toEqual({
    authenticated,
    provider: authenticated ? 'anthropic' : undefined,
  })
}

/**
 * Drives the browser + paste half of the login flow: consumes the `auth_url`
 * event (asserting it carries the claude.ai authorize URL), consumes the
 * `paste` event, then posts the pasted input.
 *
 * @param {AgentApp} app - the in-process app.
 * @param {AsyncGenerator<SseEvent>} events - the login stream to read from.
 * @param {string} input - the pasted code or redirect URL.
 * @returns {Promise<void>}
 */
async function completePasteLogin(
  app: AgentApp,
  events: AsyncGenerator<SseEvent>,
  input: string,
): Promise<void> {
  const authUrl = await expectEvent(events, 'auth_url')
  const { url } = JSON.parse(authUrl.data) as { url: string }
  expect(url).toContain('https://claude.ai/oauth/authorize')
  expect(url).toContain('redirect_uri=')
  await expectEvent(events, 'paste')
  const response = await postJson(app, '/auth/login/paste', { input })
  expect(response.status).toBe(204)
}

export {
  completePasteLogin,
  CREDENTIAL,
  expectStatus,
  injectCredential,
  mockAnthropicTokenEndpoint,
  postJson,
  tokenResponse,
}
