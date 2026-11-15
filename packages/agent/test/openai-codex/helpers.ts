import { promisify } from 'node:util'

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

// The subset of node:zlib this module relies on.
interface ZlibWithZstd {
  /** Async zstd decompression (Node >= 22.15); absent on older runtimes. */
  zstdDecompress?:
    | ((data: Uint8Array, callback: (error: Error | null, result: Uint8Array) => void) => void)
    | undefined
  /** Sync fallback for runtimes without the async variant. */
  zstdDecompressSync: (data: Uint8Array) => Uint8Array
}

// Prefers node:zlib's async zstdDecompress; falls back to zstdDecompressSync
// on runtimes that only ship the sync variant.
function decompressZstd(bytes: Uint8Array): Promise<Uint8Array> {
  const zlib = process.getBuiltinModule('node:zlib') as ZlibWithZstd
  const decompress = zlib.zstdDecompress
  if (decompress === undefined) {
    // oxlint-disable-next-line node/no-sync -- only reachable on runtimes without async zstd
    return Promise.resolve(zlib.zstdDecompressSync(bytes))
  }
  return promisify(decompress)(bytes)
}

// pi's Codex transport zstd-compresses the request body when node:zlib
// supports it (Node >= 22.15); the mock must see the JSON either way.
async function readBody(init?: RequestInit): Promise<string> {
  const raw = init?.body
  if (typeof raw === 'string' || raw === undefined) {
    return String(raw)
  }
  const bytes = raw instanceof ArrayBuffer ? new Uint8Array(raw) : raw
  if (new Headers(init?.headers).get('content-encoding') === 'zstd') {
    return Buffer.from(await decompressZstd(bytes)).toString('utf8')
  }
  return Buffer.from(bytes).toString('utf8')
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
      return this.tokenExchange(init)
    }
    if (url === USER_CODE_URL) {
      return this.deviceUsercode(init)
    }
    if (url === DEVICE_TOKEN_URL) {
      return this.deviceTokenPoll(init)
    }
    if (url.startsWith(RESPONSES_URL)) {
      return this.responsesCall(init)
    }
    throw new Error(`unexpected fetch: ${url}`)
  }

  private tokenExchange(init?: RequestInit): Response | Promise<Response> {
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

  private async deviceUsercode(init?: RequestInit): Promise<Response> {
    const body = JSON.parse(await readBody(init)) as Record<string, unknown>
    this.usercodes.push(body)
    if (!this.options.usercode) {
      return unexpected('device usercode endpoint')
    }
    return this.options.usercode()
  }

  private async deviceTokenPoll(init?: RequestInit): Promise<Response> {
    const body = JSON.parse(await readBody(init)) as Record<string, unknown>
    this.devicePolls.push(body)
    if (!this.options.devicePoll) {
      return unexpected('device token endpoint')
    }
    return this.options.devicePoll(body, this.devicePolls.length - 1)
  }

  private async responsesCall(init?: RequestInit): Promise<Response> {
    const request: CodexResponsesRequest = {
      authorization: new Headers(init?.headers).get('authorization'),
      body: JSON.parse(await readBody(init)) as Record<string, unknown>,
    }
    this.responses.push(request)
    if (!this.options.responses) {
      return unexpected('codex responses endpoint')
    }
    return this.options.responses(request, this.responses.length - 1)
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
  codexReply,
  DEVICE_REDIRECT_URI,
  DEVICE_VERIFICATION_URI,
  mockOpenAiCodexApi,
  OpenAiCodexMock,
  sseResponse,
  DEVICE_TOKEN_URL,
  RESPONSES_URL,
  TOKEN_URL,
  USER_CODE_URL,
  type OpenAiCodexCalls,
  type OpenAiCodexMockOptions,
}
export { codexAccessToken, codexTokenResponse, unsignedJwt } from '../codex/jwt'
