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

interface KimiRequestRecord {
  body: Record<string, unknown>
  headers: Record<string, string>
}

interface KimiCalls {
  readonly deviceAuthorizations: KimiRequestRecord[]
  readonly tokens: KimiRequestRecord[]
  readonly chats: KimiRequestRecord[]
}

interface KimiEndpointOptions {
  deviceAuthorization?: (record: KimiRequestRecord) => Response | Promise<Response>
  token?: (record: KimiRequestRecord, index: number) => Response | Promise<Response>
  chat?: (record: KimiRequestRecord, index: number) => Response | Promise<Response>
  other?: (input: RequestInfo | URL, init?: RequestInit) => Response | Promise<Response>
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input
  }
  return input instanceof URL ? input.href : input.url
}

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

function mockKimiEndpoints(options: KimiEndpointOptions = {}): KimiCalls {
  const calls: KimiCalls = { deviceAuthorizations: [], tokens: [], chats: [] }
  vi.stubGlobal('fetch', vi.fn(kimiFetchHandler(options, calls)))
  return calls
}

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

function pendingTokenResponse(): Response {
  return Response.json({ error: 'authorization_pending' }, { status: 400 })
}

function kimiTokenResponse(accessToken: string, refreshToken: string, expiresIn = 3600): Response {
  return Response.json(
    { access_token: accessToken, refresh_token: refreshToken, expires_in: expiresIn },
    { status: 200 },
  )
}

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
