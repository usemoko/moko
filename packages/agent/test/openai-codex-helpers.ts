import { vi } from 'vite-plus/test'

/**
 * Driving helpers for the OpenAI Codex tests: fetch mocks for the Codex
 * token/device/responses endpoints, JWT identity fixtures, and canned
 * responses-API reply frames. pi internals are never touched; every
 * endpoint the flow can hit is mocked at globalThis.fetch.
 */

const TOKEN_URL = 'https://auth.openai.com/oauth/token'
const USER_CODE_URL = 'https://auth.openai.com/api/accounts/deviceauth/usercode'
const DEVICE_TOKEN_URL = 'https://auth.openai.com/api/accounts/deviceauth/token'
const RESPONSES_URL = 'https://chatgpt.com/backend-api/codex/responses'

/** The verification page the device flow points the user at. */
const DEVICE_VERIFICATION_URI = 'https://auth.openai.com/codex/device'
/** The device flow's token-exchange redirect_uri. */
const DEVICE_REDIRECT_URI = 'https://auth.openai.com/deviceauth/callback'

/** One recorded Codex responses (chat) request. */
interface CodexResponsesRequest {
  /** The Authorization header pi attached, e.g. "Bearer <access>". */
  authorization: string | null
  /** The parsed JSON request body. */
  body: Record<string, unknown>
}

/** Everything the mock observed, live. */
interface OpenAiCodexCalls {
  /** Recorded token endpoint request bodies (form-decoded). */
  readonly tokens: Record<string, unknown>[]
  /** Recorded device usercode request bodies. */
  readonly usercodes: Record<string, unknown>[]
  /** Recorded device token poll request bodies. */
  readonly devicePolls: Record<string, unknown>[]
  /** Recorded Codex responses requests, one per attempt. */
  readonly responses: CodexResponsesRequest[]
}

interface OpenAiCodexMockOptions {
  /** Produces the token endpoint response for each request body. */
  token?: (body: Record<string, unknown>) => Response | Promise<Response>
  /** Produces the device usercode response. */
  usercode?: () => Response | Promise<Response>
  /** Produces the device token poll response (403/404 = still pending). */
  devicePoll?: (body: Record<string, unknown>, index: number) => Response | Promise<Response>
  /** Produces the Codex responses endpoint response for each request. */
  responses?: (request: CodexResponsesRequest, index: number) => Response | Promise<Response>
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input
  }
  return input instanceof URL ? input.href : input.url
}

function unexpected(endpoint: string): never {
  throw new Error(`unexpected fetch: ${endpoint}`)
}

// pi's Codex transport zstd-compresses the request body when node:zlib
// supports it (Node >= 22.15); the mock must see the JSON either way.
function readBody(init?: RequestInit): string {
  const raw = init?.body
  const bytes =
    typeof raw === 'string'
      ? undefined
      : raw instanceof ArrayBuffer
        ? new Uint8Array(raw)
        : (raw as Uint8Array | undefined)
  if (bytes !== undefined && new Headers(init?.headers).get('content-encoding') === 'zstd') {
    const zlib = process.getBuiltinModule('node:zlib') as {
      zstdDecompressSync: (data: Uint8Array) => Uint8Array
    }
    return Buffer.from(zlib.zstdDecompressSync(bytes)).toString('utf-8')
  }
  if (bytes !== undefined) {
    return Buffer.from(bytes).toString('utf-8')
  }
  return String(raw)
}

class OpenAiCodexMock implements OpenAiCodexCalls {
  readonly tokens: Record<string, unknown>[] = []
  readonly usercodes: Record<string, unknown>[] = []
  readonly devicePolls: Record<string, unknown>[] = []
  readonly responses: CodexResponsesRequest[] = []
  private readonly options: OpenAiCodexMockOptions

  constructor(options: OpenAiCodexMockOptions) {
    this.options = options
  }

  handle(input: RequestInfo | URL, init?: RequestInit): Response | Promise<Response> {
    const url = requestUrl(input)
    if (url === TOKEN_URL) {
      const body = Object.fromEntries(new URLSearchParams(String(init?.body))) as Record<
        string,
        unknown
      >
      this.tokens.push(body)
      if (!this.options.token) {
        return unexpected('token endpoint')
      }
      return this.options.token(body)
    }
    if (url === USER_CODE_URL) {
      this.usercodes.push(JSON.parse(readBody(init)) as Record<string, unknown>)
      if (!this.options.usercode) {
        return unexpected('device usercode endpoint')
      }
      return this.options.usercode()
    }
    if (url === DEVICE_TOKEN_URL) {
      const body = JSON.parse(readBody(init)) as Record<string, unknown>
      this.devicePolls.push(body)
      if (!this.options.devicePoll) {
        return unexpected('device token endpoint')
      }
      return this.options.devicePoll(body, this.devicePolls.length - 1)
    }
    if (url.startsWith(RESPONSES_URL)) {
      const request: CodexResponsesRequest = {
        authorization: new Headers(init?.headers).get('authorization'),
        body: JSON.parse(readBody(init)) as Record<string, unknown>,
      }
      this.responses.push(request)
      if (!this.options.responses) {
        return unexpected('codex responses endpoint')
      }
      return this.options.responses(request, this.responses.length - 1)
    }
    throw new Error(`unexpected fetch: ${url}`)
  }
}

/**
 * Mocks globalThis.fetch so the OpenAI Codex endpoints are handled locally;
 * every other URL fails the test (compose with the Anthropic mock for
 * multi-provider tests).
 *
 * @param {OpenAiCodexMockOptions} [options] - per-endpoint response handlers
 *   (defaults fail the test).
 * @returns {OpenAiCodexCalls} the observed requests, live.
 */
function mockOpenAiCodexApi(options: OpenAiCodexMockOptions = {}): OpenAiCodexCalls {
  const mock = new OpenAiCodexMock(options)
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => mock.handle(input, init)),
  )
  return mock
}

/**
 * Builds an unsigned JWT fixture: base64url header.payload.signature
 * segments, no signature material. The identity decode never verifies.
 *
 * @param {Record<string, unknown>} payload - the JWT payload claims.
 * @returns {string} the JWT string.
 */
function unsignedJwt(payload: Record<string, unknown>): string {
  const segment = (value: Record<string, unknown>): string =>
    Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${segment({ alg: 'none', typ: 'JWT' })}.${segment(payload)}.`
}

/** The JWT claim path carrying the ChatGPT workspace/plan claims. */
const CODEX_AUTH_CLAIM = 'https://api.openai.com/auth'
/** The JWT claim path carrying the profile email. */
const CODEX_PROFILE_CLAIM = 'https://api.openai.com/profile'

/**
 * A Codex access-token JWT fixture carrying the ChatGPT workspace/plan
 * claims and the profile email, as auth.openai.com issues them.
 *
 * @param {object} [identity] - claim overrides.
 * @param {string} [identity.accountId] - the chatgpt_account_id claim.
 * @param {string} [identity.email] - the profile email claim.
 * @param {string} [identity.planType] - the chatgpt_plan_type claim.
 * @returns {string} the access-token JWT.
 */
function codexAccessToken(
  identity: { accountId?: string; email?: string; planType?: string } = {},
): string {
  const { accountId = 'chatgpt-acc-1', email = 'Ada@Example.com ', planType = 'Plus' } = identity
  return unsignedJwt({
    exp: 1_800_000_000,
    [CODEX_AUTH_CLAIM]: { chatgpt_account_id: accountId, chatgpt_plan_type: planType },
    [CODEX_PROFILE_CLAIM]: { email },
  })
}

/**
 * A successful Codex token endpoint response; the access token is a JWT so
 * pi-ai's account-id extraction and the vendored identity decode both have
 * their recorded fixture.
 *
 * @param {string} accessJwt - the access token (a JWT).
 * @param {string} refreshToken - the refresh token to return.
 * @returns {Response} the JSON token response.
 */
function codexTokenResponse(accessJwt: string, refreshToken: string): Response {
  return Response.json(
    { access_token: accessJwt, refresh_token: refreshToken, expires_in: 3600 },
    { status: 200 },
  )
}

/**
 * Builds one SSE event frame.
 *
 * @param {string} name - the SSE event name.
 * @param {Record<string, unknown>} data - the JSON payload.
 * @returns {string} the framed event text.
 */
function frame(name: string, data: Record<string, unknown>): string {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`
}

/**
 * A canned streaming reply from the Codex responses endpoint: one message
 * item whose text arrives as the given deltas, then a completed response.
 *
 * @param {...string} deltas - successive text deltas of the reply.
 * @returns {string} the full SSE body.
 */
function codexReply(...deltas: string[]): string {
  const text = deltas.join('')
  const response = {
    id: 'resp_test',
    status: 'completed',
    output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
    usage: { input_tokens: 8, output_tokens: 4, total_tokens: 12 },
  }
  const frames = [
    frame('response.created', { type: 'response.created', response: { id: 'resp_test' } }),
    frame('response.output_item.added', {
      type: 'response.output_item.added',
      output_index: 0,
      item: { type: 'message', content: [{ type: 'output_text', text: '' }] },
    }),
    ...deltas.map((delta) =>
      frame('response.output_text.delta', {
        type: 'response.output_text.delta',
        output_index: 0,
        content_index: 0,
        delta,
      }),
    ),
    frame('response.completed', { type: 'response.completed', response }),
  ]
  return frames.join('')
}

/**
 * Wraps canned SSE frames in a streaming response.
 *
 * @param {string} body - the SSE frame text.
 * @returns {Response} the streaming response.
 */
function sseResponse(body: string): Response {
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  })
}

export {
  codexAccessToken,
  codexReply,
  codexTokenResponse,
  DEVICE_REDIRECT_URI,
  DEVICE_VERIFICATION_URI,
  mockOpenAiCodexApi,
  OpenAiCodexMock,
  sseResponse,
  unsignedJwt,
  CODEX_AUTH_CLAIM,
  CODEX_PROFILE_CLAIM,
  DEVICE_TOKEN_URL,
  RESPONSES_URL,
  TOKEN_URL,
  USER_CODE_URL,
  type OpenAiCodexCalls,
  type OpenAiCodexMockOptions,
}
