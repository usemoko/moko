import { KIMI_CLI_VERSION } from '@moko/agent-auth'
import { expect, vi } from 'vite-plus/test'

/**
 * Driving helpers for the Kimi provider tests (spec #21, ticket #28):
 * fetch mocks for the Kimi device-authorization/token endpoints and the
 * coding chat-completions API, fingerprint-header and API-key-boundary
 * assertions, JWT access
 * token fixtures, and canned OpenAI-compatible streaming replies. All
 * behavior is asserted at the sidecar HTTP seam with Kimi's endpoints
 * mocked; pi internals are never touched.
 */

const KIMI_OAUTH_BASE = 'https://auth.kimi.com'
const DEVICE_AUTHORIZATION_URL = `${KIMI_OAUTH_BASE}/api/oauth/device_authorization`
const TOKEN_URL = `${KIMI_OAUTH_BASE}/api/oauth/token`
const CHAT_COMPLETIONS_URL = 'https://api.kimi.com/coding/v1/chat/completions'

/** pi-ai/upstream's Kimi OAuth client id (vendored constant, not invented). */
const KIMI_CLIENT_ID = '17e5f671-d194-4dfb-9706-5516cb48c098'

/** The persisted device id is 32 lowercase hex chars (UUID, dashes stripped). */
const KIMI_DEVICE_ID_PATTERN = /^[0-9a-f]{32}$/u

/** One recorded outbound Kimi request. */
interface KimiRequestRecord {
  /** The parsed URL-encoded form body. */
  body: Record<string, unknown>
  /** The fingerprint-relevant request headers, lowercased. */
  headers: Record<string, string>
}

/** Everything the mocked Kimi endpoints observed, live. */
interface KimiCalls {
  /** Recorded device-authorization requests. */
  readonly deviceAuthorizations: KimiRequestRecord[]
  /** Recorded token endpoint requests (device-code polls and refreshes). */
  readonly tokens: KimiRequestRecord[]
  /** Recorded chat-completions requests. */
  readonly chats: KimiRequestRecord[]
}

interface KimiEndpointOptions {
  /** Produces the device-authorization response for each request. */
  deviceAuthorization?: (record: KimiRequestRecord) => Response | Promise<Response>
  /** Produces the token endpoint response for each request. */
  token?: (record: KimiRequestRecord, index: number) => Response | Promise<Response>
  /** Produces the chat-completions response for each request. */
  chat?: (record: KimiRequestRecord, index: number) => Response | Promise<Response>
  /** Handles any other URL (e.g. a composed Anthropic mock); default fails the test. */
  other?: (input: RequestInfo | URL, init?: RequestInit) => Response | Promise<Response>
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input
  }
  return input instanceof URL ? input.href : input.url
}

// Records the parsed form body and the fingerprint-relevant headers.
function recordRequest(init: RequestInit | undefined): KimiRequestRecord {
  const headers = new Headers(init?.headers)
  const snapshot: Record<string, string> = {}
  headers.forEach((value, name) => {
    if (name === 'user-agent' || name === 'authorization' || name.startsWith('x-msh-')) {
      snapshot[name] = value
    }
  })
  const body: Record<string, unknown> = {}
  const form = new URLSearchParams(String(init?.body ?? ''))
  form.forEach((value, name) => {
    body[name] = value
  })
  return { body, headers: snapshot }
}

function unexpectedUrl(url: unknown): never {
  throw new Error(`unexpected fetch: ${String(url)}`)
}

/**
 * Builds the mocked Kimi fetch handler: records each request and dispatches
 * to the matching `options` handler, failing on unhandled URLs.
 *
 * @param {KimiEndpointOptions} options - per-endpoint response handlers.
 * @param {KimiCalls} calls - the live request logs to record into.
 * @returns {(input: RequestInfo | URL, init?: RequestInit) => Response | Promise<Response>}
 *   the fetch implementation.
 */
function kimiFetchHandler(
  options: KimiEndpointOptions,
  calls: KimiCalls,
): (input: RequestInfo | URL, init?: RequestInit) => Response | Promise<Response> {
  let tokenIndex = 0
  let chatIndex = 0
  return (input, init) => {
    const url = requestUrl(input)
    const track = (log: KimiRequestRecord[]): KimiRequestRecord => {
      const record = recordRequest(init)
      log.push(record)
      return record
    }
    if (url === DEVICE_AUTHORIZATION_URL) {
      return (options.deviceAuthorization ?? unexpectedUrl)(track(calls.deviceAuthorizations))
    }
    if (url === TOKEN_URL) {
      return (options.token ?? unexpectedUrl)(track(calls.tokens), tokenIndex++)
    }
    if (url === CHAT_COMPLETIONS_URL) {
      return (options.chat ?? unexpectedUrl)(track(calls.chats), chatIndex++)
    }
    return options.other ? options.other(input, init) : unexpectedUrl(url)
  }
}

/**
 * Mocks globalThis.fetch so Kimi auth and API requests are handled locally;
 * every unhandled URL fails the test (or delegates to `options.other`).
 *
 * @param {KimiEndpointOptions} [options] - per-endpoint response handlers
 *   (defaults fail the test).
 * @returns {KimiCalls} the observed requests, live.
 */
function mockKimiEndpoints(options: KimiEndpointOptions = {}): KimiCalls {
  const calls: KimiCalls = { deviceAuthorizations: [], tokens: [], chats: [] }
  vi.stubGlobal('fetch', vi.fn(kimiFetchHandler(options, calls)))
  return calls
}

/**
 * A successful device-authorization response (RFC 8628): the user code, the
 * verification URIs, and a 1s poll interval so tests stay fast.
 *
 * @param {Record<string, unknown>} [overrides] - field overrides.
 * @returns {Response} the JSON device-authorization response.
 */
function deviceAuthorizationResponse(overrides: Record<string, unknown> = {}): Response {
  return Response.json({
    device_code: 'kimi-device-code-1',
    user_code: 'WDAB-CDEX',
    verification_uri: `${KIMI_OAUTH_BASE}/device`,
    verification_uri_complete: `${KIMI_OAUTH_BASE}/device?user_code=WDAB-CDEX`,
    interval: 1,
    expires_in: 600,
    ...overrides,
  })
}

/**
 * A device-code token poll response: still waiting for the user.
 *
 * @returns {Response} the authorization_pending response.
 */
function pendingTokenResponse(): Response {
  return Response.json({ error: 'authorization_pending' }, { status: 400 })
}

/**
 * A successful token endpoint response (device poll or refresh).
 *
 * @param {string} accessToken - the access token to return.
 * @param {string} refreshToken - the refresh token to return.
 * @param {number} [expiresIn] - the access-token lifetime in seconds.
 * @returns {Response} the JSON token response.
 */
function kimiTokenResponse(accessToken: string, refreshToken: string, expiresIn = 3600): Response {
  return Response.json(
    { access_token: accessToken, refresh_token: refreshToken, expires_in: expiresIn },
    { status: 200 },
  )
}

/**
 * Base64url-encodes a JSON value as a JWT segment.
 *
 * @param {Record<string, unknown>} value - the JSON value to encode.
 * @returns {string} the base64url-encoded segment.
 */
function jwtSegment(value: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
}

/**
 * Builds an unsigned JWT-shaped access token fixture: pi-ai's Kimi flow
 * treats the access token opaquely, while moko's identity capture decodes
 * its `user_id`/`sub` claims.
 *
 * @param {Record<string, unknown>} payload - the JWT claim payload.
 * @returns {string} the JWT string.
 */
function kimiJwt(payload: Record<string, unknown>): string {
  return `${jwtSegment({ alg: 'none', typ: 'JWT' })}.${jwtSegment(payload)}.test-signature`
}

/**
 * One OpenAI-compatible chat-completion SSE chunk with fixed test metadata.
 *
 * @param {Record<string, unknown>} delta - the choice delta to carry.
 * @param {Record<string, unknown>} [extra] - top-level field overrides.
 * @returns {string} the serialized SSE frame.
 */
function chatChunk(delta: Record<string, unknown>, extra: Record<string, unknown> = {}): string {
  return `data: ${JSON.stringify({
    id: 'chatcmpl-test',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'k3',
    choices: [{ index: 0, ...delta }],
    ...extra,
  })}\n\n`
}

/**
 * A canned streaming reply from the Kimi coding chat-completions endpoint:
 * OpenAI-compatible SSE chunks whose deltas carry the given text, then a
 * stop finish.
 *
 * @param {...string} deltas - successive text deltas of the reply.
 * @returns {string} the full SSE body.
 */
function kimiChatReply(...deltas: string[]): string {
  const frames = [
    // oxlint-disable-next-line unicorn/no-null -- the OpenAI stream fixture requires a JSON null
    chatChunk({ delta: { role: 'assistant', content: '' }, finish_reason: null }),
    // oxlint-disable-next-line unicorn/no-null -- the OpenAI stream fixture requires a JSON null
    ...deltas.map((text) => chatChunk({ delta: { content: text }, finish_reason: null })),
    chatChunk(
      { delta: {}, finish_reason: 'stop' },
      { usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 } },
    ),
    'data: [DONE]\n\n',
  ]
  return frames.join('')
}

/**
 * Asserts a recorded Kimi request carries the vendored KimiCLI-compatible
 * fingerprint headers: the persisted 32-hex device id, the kimi_cli
 * platform, and the moko client version.
 *
 * @param {KimiRequestRecord} record - the recorded request.
 * @returns {string} the observed device id.
 */
function expectKimiFingerprintHeaders(record: KimiRequestRecord): string {
  expect(record.headers['user-agent']).toBe(`KimiCLI/${KIMI_CLI_VERSION}`)
  expect(record.headers['x-msh-platform']).toBe('kimi_cli')
  expect(record.headers['x-msh-version']).toBe(KIMI_CLI_VERSION)
  expect(record.headers['x-msh-device-id']).toMatch(KIMI_DEVICE_ID_PATTERN)
  expect(record.headers['x-msh-device-name']).toBeTruthy()
  expect(record.headers['x-msh-device-model']).toBeTruthy()
  expect(record.headers['x-msh-os-version']).toBeTruthy()
  return record.headers['x-msh-device-id'] ?? ''
}

/**
 * Asserts a recorded Kimi request went out under the API-key boundary
 * (tickets #78/#82): no `X-Msh-*` fingerprint headers, and the User-Agent
 * is always moko's own identity — never KimiCLI's, and never the
 * underlying library's `pi/<version>` UA, even though pi supplies one.
 *
 * @param {KimiRequestRecord} record - the recorded request.
 * @returns {void}
 */
function expectKimiKeyRequestHeaders(record: KimiRequestRecord): void {
  // Pinned literally: the exact identity ticket #82 requires on the wire.
  expect(record.headers['user-agent']).toBe('Moko/0.1.0')
  for (const name of Object.keys(record.headers)) {
    expect(name.startsWith('x-msh-')).toBe(false)
  }
}

/**
 * Asserts every recorded Kimi chat request carried the bearer key with no
 * spoofed fingerprint identity (the API-key counterpart of the OAuth
 * fingerprint assertions).
 *
 * @param {KimiCalls} calls - the live recorded requests.
 * @param {string} key - the expected bearer API key.
 * @returns {void}
 */
function expectKeyBearerChats(calls: KimiCalls, key: string): void {
  expect(calls.chats).toHaveLength(1)
  for (const record of calls.chats) {
    expectKimiKeyRequestHeaders(record)
    expect(record.headers.authorization).toBe(`Bearer ${key}`)
  }
}

export {
  CHAT_COMPLETIONS_URL,
  deviceAuthorizationResponse,
  DEVICE_AUTHORIZATION_URL,
  expectKimiFingerprintHeaders,
  expectKimiKeyRequestHeaders,
  expectKeyBearerChats,
  KIMI_CLIENT_ID,
  kimiChatReply,
  kimiJwt,
  kimiTokenResponse,
  mockKimiEndpoints,
  pendingTokenResponse,
  TOKEN_URL,
  type KimiCalls,
  type KimiEndpointOptions,
  type KimiRequestRecord,
}
