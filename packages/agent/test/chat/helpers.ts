import { vi } from 'vite-plus/test'

import type { AgentApp } from '../../src/index'
import { readSse } from '../sse'
import type { SseEvent } from '../sse'

const MESSAGES_URL = 'https://api.anthropic.com/v1/messages'
const TOKEN_URL = 'https://platform.claude.com/v1/oauth/token'

interface MessagesRequest {
  authorization: string | null
  body: Record<string, unknown>
  signal: AbortSignal | null
}

interface AnthropicCalls {
  readonly messages: MessagesRequest[]
  readonly tokens: Record<string, unknown>[]
}

interface AnthropicMockOptions {
  messages: (request: MessagesRequest, index: number) => Response | Promise<Response>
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
      signal: init?.signal ?? null,
    }
    this.messages.push(request)
    return this.options.messages(request, this.messages.length - 1)
  }
}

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

function frame(name: string, data: Record<string, unknown>): string {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`
}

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

function sseResponse(body: string): Response {
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  })
}

function lastUserText(body: Record<string, unknown> | undefined): string {
  const messages = (Array.isArray(body?.messages) ? body.messages : []) as {
    role?: string
    content?: unknown
  }[]
  const last = messages.findLast((message) => message.role === 'user')
  if (last === undefined) return ''
  if (typeof last.content === 'string') return last.content
  if (!Array.isArray(last.content)) return ''
  return last.content
    .map((block: { text?: unknown }) => (typeof block.text === 'string' ? block.text : ''))
    .join('\n\n')
}

function jsonError(status: number, type: string, message: string): Response {
  return Response.json({ type: 'error', error: { type, message } }, { status })
}

interface CreatedChat {
  id: string
  title: string
  createdAt: number
}

async function createChat(app: AgentApp): Promise<CreatedChat> {
  const response = await app.request('http://127.0.0.1/chats', { method: 'POST' })
  if (response.status !== 201) {
    throw new Error(`expected 201 creating chat, got ${response.status}`)
  }
  return (await response.json()) as CreatedChat
}

async function resolveChatId(app: AgentApp, chatId?: string): Promise<string> {
  if (chatId !== undefined) {
    return chatId
  }
  return (await createChat(app)).id
}

async function postChat(app: AgentApp, text: string, chatId?: string): Promise<Response> {
  const id = await resolveChatId(app, chatId)
  return app.request('http://127.0.0.1/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chatId: id, text }),
  })
}

async function startChatStream(
  app: AgentApp,
  text: string,
  chatId?: string,
): Promise<{
  response: Response
  events: AsyncGenerator<SseEvent>
  chatId: string
}> {
  const id = await resolveChatId(app, chatId)
  const response = await app.request('http://127.0.0.1/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chatId: id, text }),
  })
  return {
    response,
    events: readSse(response.body as ReadableStream<Uint8Array>),
    chatId: id,
  }
}

export {
  assistantReply,
  AnthropicMock,
  CHAT_CREDENTIAL,
  createChat,
  jsonError,
  lastUserText,
  mockAnthropicApi,
  postChat,
  sseResponse,
  startChatStream,
  type AnthropicCalls,
  type AnthropicMockOptions,
  type CreatedChat,
  type MessagesRequest,
}
