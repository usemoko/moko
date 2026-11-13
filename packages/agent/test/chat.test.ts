import { createCredentialStore } from '@moko/agent-auth'
import type { AuthCredentialStore } from '@moko/agent-auth'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createAgentApp } from '../src/index'
import type { AgentApp } from '../src/index'
import { createSession } from '../src/session'
import {
  assistantReply,
  CHAT_CREDENTIAL,
  jsonError,
  mockAnthropicApi,
  sseResponse,
  startChatStream,
} from './chat-helpers'
import { createTempCredentialStore, postJson, tokenResponse } from './helpers'
import type { TempCredentialStore } from './helpers'
import { expectDelta, expectDoneText, expectError, expectSseOk } from './sse'

/**
 * Seam tests: chat runs end-to-end on the stored credential only. Each test
 * seeds one provider account through the agent-auth store's public API (the
 * same write path login uses), then exercises POST /chat at the HTTP seam
 * with the Anthropic messages + token endpoints mocked. pi internals are
 * never touched.
 */

let temp = undefined as TempCredentialStore | undefined
const stores: AuthCredentialStore[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  await temp?.cleanup(stores.splice(0))
  temp = undefined
})

// Seeds one provider account and serves it through a fresh session/app.
async function appWithAccount(
  credential: typeof CHAT_CREDENTIAL = CHAT_CREDENTIAL,
): Promise<{ app: AgentApp; store: AuthCredentialStore }> {
  temp = await createTempCredentialStore()
  const store = createCredentialStore(temp.path)
  stores.push(store)
  store.upsertAuthCredential('anthropic', credential)
  return { app: createAgentApp({ session: createSession({ credentialStore: store }) }), store }
}

// Reads /auth/status as a typed body.
async function authStatus(app: AgentApp): Promise<{
  accounts: unknown[]
  reLogin: { provider: string; cause: string }[]
  selection: unknown
}> {
  const status = await app.request('http://127.0.0.1/auth/status')
  return (await status.json()) as {
    accounts: unknown[]
    reLogin: { provider: string; cause: string }[]
    selection: unknown
  }
}

const USER_HI = [{ role: 'user', content: 'Hi' }]

describe('POST /chat streaming', () => {
  it('streams text deltas then a terminal done with the full reply', async () => {
    const api = mockAnthropicApi({ messages: () => sseResponse(assistantReply('Hel', 'lo')) })
    const { app } = await appWithAccount()

    const chat = await startChatStream(app, USER_HI)
    expectSseOk(chat.response)

    await expectDelta(chat.events, 'Hel')
    await expectDelta(chat.events, 'lo')
    await expectDoneText(chat.events, 'Hello')
    // The turn runs on the active selection's default: the only account's
    // provider with the first model of the provider's catalog.
    const [first] = api.messages
    expect(first?.body.model).toBe('claude-fable-5')
  })

  it('carries the full conversation history to Anthropic on multi-turn chats', async () => {
    const api = mockAnthropicApi({ messages: () => sseResponse(assistantReply('Fine, thanks')) })
    const { app } = await appWithAccount()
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
    const sent = (first?.body.messages ?? []) as { role: string; content: unknown }[]
    expect(sent.slice(0, 3)).toMatchObject([
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: [{ type: 'text', text: 'Hello!' }] },
      { role: 'user', content: [{ type: 'text', text: 'How are you?' }] },
    ])
  })
})

describe('POST /chat transparent refresh', () => {
  it('refreshes an expired access token before the provider call', async () => {
    const api = mockAnthropicApi({
      messages: () => sseResponse(assistantReply('fresh')),
      token: () => tokenResponse('sk-ant-oat01-refreshed', 'refreshed-refresh'),
    })
    const expired = { ...CHAT_CREDENTIAL, expires: Date.now() - 1000 }
    const { app } = await appWithAccount(expired)

    const chat = await startChatStream(app, USER_HI)
    await expectDelta(chat.events, 'fresh')
    await expectDoneText(chat.events, 'fresh')

    // The refresh hit the token endpoint and the provider call carried the
    // new access token — all on the stored credential, no login involved.
    expect(api.tokens[0]).toMatchObject({
      grant_type: 'refresh_token',
      refresh_token: 'injected-refresh',
    })
    expect(api.messages[0]?.authorization).toBe('Bearer sk-ant-oat01-refreshed')
  })

  it('surfaces a re-login state through the status endpoint when refresh fails', async () => {
    mockAnthropicApi({
      messages: () => sseResponse(assistantReply('unreachable')),
      token: () =>
        Response.json(
          { error: 'invalid_grant', error_description: 'Refresh token expired' },
          { status: 400 },
        ),
    })
    const expired = { ...CHAT_CREDENTIAL, expires: Date.now() - 1000 }
    const { app } = await appWithAccount(expired)

    const chat = await postJson(app, '/chat', { messages: USER_HI })
    expect(chat.status).toBe(401)

    // The dead account is soft-disabled and reported as needing a re-login.
    const body = await authStatus(app)
    expect(body.accounts).toEqual([])
    expect(body.reLogin).toHaveLength(1)
    expect(body.reLogin[0]?.provider).toBe('anthropic')
    expect(body.reLogin[0]?.cause).toContain('invalid_grant')
  })
})

describe('POST /chat 401 refresh and retry', () => {
  it('refreshes the credential, retries once, and persists the rotation', async () => {
    const api = mockAnthropicApi({
      messages: (_request, index) =>
        index === 0
          ? jsonError(401, 'authentication_error', 'invalid bearer token')
          : sseResponse(assistantReply('Back again')),
      token: () => tokenResponse('sk-ant-oat01-rotated', 'rotated-refresh'),
    })
    const { app, store } = await appWithAccount()

    const chat = await startChatStream(app, USER_HI)
    await expectDelta(chat.events, 'Back again')
    await expectDoneText(chat.events, 'Back again')

    expect(api.messages).toHaveLength(2)
    // The rotation is persisted in the credential store, not just in memory.
    const [row] = store.listAuthCredentials('anthropic')
    expect(row?.credential).toMatchObject({
      type: 'oauth',
      access: 'sk-ant-oat01-rotated',
      refresh: 'rotated-refresh',
    })
  })

  it('sends the rotated access token on the retried request', async () => {
    const api = mockAnthropicApi({
      messages: (_request, index) =>
        index === 0
          ? jsonError(401, 'authentication_error', 'invalid bearer token')
          : sseResponse(assistantReply('ok')),
      token: () => tokenResponse('sk-ant-oat01-rotated', 'rotated-refresh'),
    })
    const { app } = await appWithAccount()

    const chat = await startChatStream(app, USER_HI)
    await expectDelta(chat.events, 'ok')
    await expectDoneText(chat.events, 'ok')
    expect(api.tokens[0]?.grant_type).toBe('refresh_token')
    expect(api.messages[1]?.authorization).toBe('Bearer sk-ant-oat01-rotated')
  })
})

describe('POST /chat request validation', () => {
  it('returns a 401 JSON error when no provider account is stored', async () => {
    mockAnthropicApi({ messages: () => sseResponse(assistantReply('unreachable')) })
    const { app } = await appWithAccount()
    await app.request('http://127.0.0.1/auth/logout', { method: 'POST' })

    const response = await postJson(app, '/chat', { messages: USER_HI })
    expect(response.status).toBe(401)
    const body = (await response.json()) as { error?: string }
    expect(body.error).toContain('sign in')
  })

  it('rejects malformed conversation payloads with 400', async () => {
    const { app } = await appWithAccount()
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
    const { app } = await appWithAccount()

    const chat = await startChatStream(app, USER_HI)
    expectSseOk(chat.response)
    await expectError(chat.events, 'upstream exploded')
  })
})
