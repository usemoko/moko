import { vi } from 'vite-plus/test'

import type { AgentApp } from '../../src/index'
import { readSse } from '../sse'
import type { SseEvent } from '../sse'

/**
 * Driving helpers for the agent chat tests: a fetch mock for the Anthropic
 * messages endpoint (plus the token endpoint used by the 401-refresh path),
 * canned SSE reply frames, and the chat stream opener. pi internals are
 * never touched.
 */

const MESSAGES_URL = 'https://api.anthropic.com/v1/messages'
const TOKEN_URL = 'https://platform.claude.com/v1/oauth/token'

/** One recorded outbound Anthropic messages request. */
interface MessagesRequest {
  /** The Authorization header pi attached, e.g. "Bearer <access>". */
  authorization: string | null
  /** The parsed JSON request body. */
  body: Record<string, unknown>
}

/** Everything the mock observed, live. */
interface AnthropicCalls {
  /** Recorded messages requests, one per attempt. */
  readonly messages: MessagesRequest[]
  /** Recorded token endpoint request bodies. */
  readonly tokens: Record<string, unknown>[]
}

interface AnthropicMockOptions {
  /** Produces the messages endpoint response for each request. */
  messages: (request: MessagesRequest, index: number) => Response | Promise<Response>
  /** Produces the token endpoint response (default: fail the test). */
  token?: (body: Record<string, unknown>) => Response | Promise<Response>
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input.split('?')[0]
  }
  const raw = input instanceof URL ? input.href : input.url
  // The Anthropic SDK appends beta query flags; match on the path only.
  return raw.split('?')[0]
}

function unexpectedTokenRequest(): never {
  throw new Error('unexpected fetch: token endpoint')
}

class AnthropicMock implements AnthropicCalls {
  readonly messages: MessagesRequest[] = []
  readonly tokens: Record<string, unknown>[] = []
  private readonly options: AnthropicMockOptions

  constructor(options: AnthropicMockOptions) {
    this.options = options
  }

  handle(input: RequestInfo | URL, init?: RequestInit): Response | Promise<Response> {
    const url = requestUrl(input)
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>
    if (url === TOKEN_URL) {
      return this.routeToken(body)
    }
    if (url === MESSAGES_URL) {
      return this.routeMessage(init, body)
    }
    throw new Error(`unexpected fetch: ${url}`)
  }

  private routeToken(body: Record<string, unknown>): Response | Promise<Response> {
    this.tokens.push(body)
    return (this.options.token ?? unexpectedTokenRequest)(body)
  }

  private routeMessage(init: RequestInit | undefined, body: Record<string, unknown>) {
    const request: MessagesRequest = {
      authorization: new Headers(init?.headers).get('authorization'),
      body,
    }
    this.messages.push(request)
    return this.options.messages(request, this.messages.length - 1)
  }
}

/**
 * Mocks globalThis.fetch so Anthropic API requests are handled locally;
 * every other URL fails the test.
 *
 * @param {AnthropicMockOptions} options - per-endpoint response handlers.
 * @returns {AnthropicCalls} the observed requests, live.
 */
function mockAnthropicApi(options: AnthropicMockOptions): AnthropicCalls {
  const mock = new AnthropicMock(options)
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => mock.handle(input, init)),
  )
  return mock
}

/**
 * An injected credential whose access token pi recognizes as OAuth: the
 * provider switches to Bearer auth only when the token looks like
 * `sk-ant-oat…`.
 */
const CHAT_CREDENTIAL = {
  type: 'oauth',
  refresh: 'injected-refresh',
  access: 'sk-ant-oat01-injected',
  expires: Date.now() + 3_600_000,
} as const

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
 * A canned streaming reply from the Anthropic messages endpoint: one
 * content block whose text arrives as the given deltas, then end_turn.
 *
 * @param {...string} deltas - successive text deltas of the reply.
 * @returns {string} the full SSE body.
 */
function assistantReply(...deltas: string[]): string {
  const frames = [
    frame('message_start', {
      type: 'message_start',
      message: {
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        model: 'claude-sonnet-5-5',
        content: [],
        usage: { input_tokens: 8, output_tokens: 0 },
      },
    }),
    frame('content_block_start', {
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'text', text: '' },
    }),
    ...deltas.map((text) =>
      frame('content_block_delta', {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text },
      }),
    ),
    frame('content_block_stop', { type: 'content_block_stop', index: 0 }),
    frame('message_delta', {
      type: 'message_delta',
      delta: { stop_reason: 'end_turn' },
      usage: { output_tokens: 4 },
    }),
    frame('message_stop', { type: 'message_stop' }),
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

/**
 * A JSON error response from the Anthropic messages endpoint.
 *
 * @param {number} status - the HTTP status.
 * @param {string} type - the Anthropic error type.
 * @param {string} message - the error message.
 * @returns {Response} the error response.
 */
function jsonError(status: number, type: string, message: string): Response {
  return Response.json({ type: 'error', error: { type, message } }, { status })
}

/**
 * Opens the POST /chat SSE stream with the given conversation.
 *
 * @param {AgentApp} app - the in-process app.
 * @param {unknown} messages - the conversation messages.
 * @returns {Promise<{ response: Response; events: AsyncGenerator<SseEvent> }>} the
 *   raw response plus its parsed event stream.
 */
async function startChatStream(
  app: AgentApp,
  messages: unknown,
): Promise<{
  response: Response
  events: AsyncGenerator<SseEvent>
}> {
  const response = await app.request('http://127.0.0.1/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages }),
  })
  return { response, events: readSse(response.body as ReadableStream<Uint8Array>) }
}

export {
  assistantReply,
  AnthropicMock,
  CHAT_CREDENTIAL,
  jsonError,
  mockAnthropicApi,
  sseResponse,
  startChatStream,
  type AnthropicCalls,
  type AnthropicMockOptions,
  type MessagesRequest,
}
