import { afterEach, vi } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import { lastUserText, sseResponse, startChatStream } from './chat/helpers'
import type { MessagesRequest } from './chat/helpers'
import { kimiChatReply } from './kimi/helpers'
import { expectDelta, expectDoneText, expectEvent, expectSseOk, readSse } from './sse'
import type { SseEvent } from './sse'

const CHAT_COMPLETIONS_URL = 'https://api.kimi.com/coding/v1/chat/completions'
const RESPONSES_URL = 'https://api.openai.com/v1/responses'
const MODELS_URL = 'https://api.openai.com/v1/models'

afterEach(() => {
  vi.unstubAllGlobals()
})

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input
  }
  if (input instanceof URL) {
    return input.href
  }
  return input.url
}

function systemBlob(request: MessagesRequest): string {
  const { system } = request.body
  if (typeof system === 'string') {
    return system
  }
  if (!Array.isArray(system)) {
    return ''
  }
  return system
    .map((block) => {
      if (block && typeof block === 'object' && 'text' in block) {
        const { text } = block
        return typeof text === 'string' ? text : ''
      }
      return ''
    })
    .concat(lastUserText(request.body))
    .join('\n')
}

function mockKimiChatJson(reply: string): {
  chats: Record<string, unknown>[]
  generations: Record<string, unknown>[]
} {
  const chats: Record<string, unknown>[] = []
  const generations: Record<string, unknown>[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = requestUrl(input)
      if (url === CHAT_COMPLETIONS_URL) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>
        if (JSON.stringify(body.tools ?? []).includes('propose_teaching_policy')) {
          generations.push(body)
        } else {
          chats.push(body)
        }
        return sseResponse(kimiChatReply(reply))
      }
      throw new Error(`unexpected fetch: ${url}`)
    }),
  )
  return { chats, generations }
}

function mockSiwcTerminal(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => {
      const url = requestUrl(input)
      if (url === MODELS_URL || url.startsWith(`${MODELS_URL}?`)) {
        return Response.json({
          data: [
            { id: 'gpt-4.1', object: 'model' },
            { id: 'chat-latest', object: 'model' },
          ],
        })
      }
      if (url === RESPONSES_URL) {
        return Response.json(
          {
            error: {
              code: 'subscription_sharing_user_not_eligible',
              message: 'This ChatGPT account is not eligible for subscription sharing.',
            },
          },
          { status: 403 },
        )
      }
      throw new Error(`unexpected fetch: ${url}`)
    }),
  )
}

async function postChatBody(
  app: AgentApp,
  body: Record<string, unknown>,
): Promise<{ response: Response; events: AsyncGenerator<SseEvent> }> {
  const response = await app.request('http://127.0.0.1/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return {
    response,
    events: readSse(response.body as ReadableStream<Uint8Array>),
  }
}

async function streamExpectEvent(args: {
  app: AgentApp
  text: string
  chatId: string
  eventName: string
}): Promise<Record<string, unknown>> {
  const stream = await startChatStream(args.app, args.text, args.chatId)
  expectSseOk(stream.response)
  const event = await expectEvent(stream.events, args.eventName)
  return JSON.parse(event.data) as Record<string, unknown>
}

async function streamExpectReply(args: {
  app: AgentApp
  text: string
  chatId: string
  reply: string
}): Promise<Record<string, unknown>> {
  const stream = await startChatStream(args.app, args.text, args.chatId)
  expectSseOk(stream.response)
  await expectDelta(stream.events, args.reply)
  return expectDoneText(stream.events, args.reply)
}

export {
  mockKimiChatJson,
  mockSiwcTerminal,
  postChatBody,
  streamExpectEvent,
  streamExpectReply,
  systemBlob,
}
