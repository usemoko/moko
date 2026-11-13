import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createAgentApp } from '../src/index'
import {
  assistantReply,
  CHAT_CREDENTIAL,
  jsonError,
  mockAnthropicApi,
  sseResponse,
  startChatStream,
} from './chat-helpers'
import { injectCredential, postJson, tokenResponse } from './helpers'
import {
  expectCredentialData,
  expectDelta,
  expectDoneText,
  expectError,
  expectEvent,
  expectSseOk,
  openRotationsStream,
} from './sse'

/**
 * Seam tests for POST /chat: the real Hono app in-process, pi's real
 * streaming machinery, and Anthropic HTTP (messages endpoint + OAuth token
 * refresh) mocked at globalThis.fetch.
 */

afterEach(() => {
  vi.unstubAllGlobals()
})

const USER_HI = [{ role: 'user', content: 'Hi' }]

describe('POST /chat streaming', () => {
  it('streams text deltas then a terminal done with the full reply', async () => {
    const api = mockAnthropicApi({ messages: () => sseResponse(assistantReply('Hel', 'lo')) })
    const app = createAgentApp()
    await injectCredential(app, CHAT_CREDENTIAL)

    const chat = await startChatStream(app, USER_HI)
    expectSseOk(chat.response)

    await expectDelta(chat.events, 'Hel')
    await expectDelta(chat.events, 'lo')
    await expectDoneText(chat.events, 'Hello')
    const [first] = api.messages
    expect(first.body.model).toBe('claude-sonnet-5-5')
  })

  it('carries the full conversation history to Anthropic on multi-turn chats', async () => {
    const api = mockAnthropicApi({ messages: () => sseResponse(assistantReply('Fine, thanks')) })
    const app = createAgentApp()
    await injectCredential(app, CHAT_CREDENTIAL)
    const history = [
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: 'Hello!' },
      { role: 'user', content: 'How are you?' },
    ]

    const chat = await startChatStream(app, history)
    await expectDelta(chat.events, 'Fine, thanks')
    await expectDoneText(chat.events, 'Fine, thanks')

    // pi appends a trailing thinking-level system message; the conversation
    // itself must arrive verbatim (the provider wraps the last user message
    // in cache-control text blocks).
    const [first] = api.messages
    const sent = first.body.messages as { role: string; content: unknown }[]
    expect(sent.slice(0, 3)).toMatchObject([
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: [{ type: 'text', text: 'Hello!' }] },
      { role: 'user', content: [{ type: 'text', text: 'How are you?' }] },
    ])
  })
})

describe('POST /chat 401 refresh and retry', () => {
  it('refreshes the credential, retries once, and forwards the rotation', async () => {
    const api = mockAnthropicApi({
      messages: (_request, index) =>
        index === 0
          ? jsonError(401, 'authentication_error', 'invalid bearer token')
          : sseResponse(assistantReply('Back again')),
      token: () => tokenResponse('sk-ant-oat01-rotated', 'rotated-refresh'),
    })
    const app = createAgentApp()
    await injectCredential(app, CHAT_CREDENTIAL)
    const rotations = await openRotationsStream(app)
    await expectEvent(rotations, 'credential')

    const chat = await startChatStream(app, USER_HI)
    await expectDelta(chat.events, 'Back again')
    await expectDoneText(chat.events, 'Back again')

    expect(api.messages).toHaveLength(2)
    await expectCredentialData(rotations, { access: 'sk-ant-oat01-rotated' })
  })

  it('sends the rotated access token on the retried request', async () => {
    const api = mockAnthropicApi({
      messages: (_request, index) =>
        index === 0
          ? jsonError(401, 'authentication_error', 'invalid bearer token')
          : sseResponse(assistantReply('ok')),
      token: () => tokenResponse('sk-ant-oat01-rotated', 'rotated-refresh'),
    })
    const app = createAgentApp()
    await injectCredential(app, CHAT_CREDENTIAL)

    const chat = await startChatStream(app, USER_HI)
    await expectDelta(chat.events, 'ok')
    await expectDoneText(chat.events, 'ok')
    expect(api.tokens[0].grant_type).toBe('refresh_token')
    expect(api.messages[1].authorization).toBe('Bearer sk-ant-oat01-rotated')
  })
})

describe('POST /chat request validation', () => {
  it('returns a 401 JSON error when no Claude credential is held', async () => {
    const app = createAgentApp()
    const response = await postJson(app, '/chat', { messages: USER_HI })
    expect(response.status).toBe(401)
    const body = (await response.json()) as { error?: string }
    expect(body.error).toContain('sign in')
  })

  it('rejects malformed conversation payloads with 400', async () => {
    const app = createAgentApp()
    const noMessages = await postJson(app, '/chat', {})
    expect(noMessages.status).toBe(400)
    const badRole = await postJson(app, '/chat', {
      messages: [{ role: 'system', content: 'x' }],
    })
    expect(badRole.status).toBe(400)
  })
})

describe('POST /chat upstream errors', () => {
  it('emits a terminal error event when Anthropic fails mid-request', async () => {
    mockAnthropicApi({ messages: () => jsonError(500, 'api_error', 'upstream exploded') })
    const app = createAgentApp()
    await injectCredential(app, CHAT_CREDENTIAL)

    const chat = await startChatStream(app, USER_HI)
    expectSseOk(chat.response)
    await expectError(chat.events, 'upstream exploded')
  })
})
