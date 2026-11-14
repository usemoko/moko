import { request } from 'node:http'

import { createCredentialStore } from '@moko/agent-auth'
import type { AuthCredentialStore, OAuthCredential } from '@moko/agent-auth'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createAgentApp } from '../src/index'
import type { AgentApp } from '../src/index'
import { createSession } from '../src/session'
import {
  AnthropicMock,
  assistantReply,
  CHAT_CREDENTIAL,
  sseResponse,
  startChatStream,
} from './chat-helpers'
import { answerLoginSelect, createTempCredentialStore, expectAccounts, postJson } from './helpers'
import type { TempCredentialStore } from './helpers'
import {
  codexAccessToken,
  codexReply,
  codexTokenResponse,
  DEVICE_REDIRECT_URI,
  DEVICE_VERIFICATION_URI,
  mockOpenAiCodexApi,
  OpenAiCodexMock,
} from './openai-codex-helpers'
import type { OpenAiCodexCalls } from './openai-codex-helpers'
import {
  expectDelta,
  expectDoneAccount,
  expectDoneText,
  expectError,
  expectEvent,
  expectSelect,
  expectSseOk,
  startLoginStream,
} from './sse'

/**
 * Seam tests for the OpenAI Codex provider (ticket #27): the real Hono app
 * in-process over a temp-file credential store, pi's real Codex OAuth flows
 * (browser + device code) driving a real loopback callback server, and
 * auth.openai.com / chatgpt.com HTTP mocked at globalThis.fetch. Identity
 * comes from the vendored JWT claim decode — the fixtures here are unsigned
 * JWTs in the exact shape auth.openai.com issues.
 */

let temp = undefined as TempCredentialStore | undefined
const stores: AuthCredentialStore[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  await temp?.cleanup(stores.splice(0))
  temp = undefined
})

// Pins the credential store to a fresh temp file and mocks the Codex
// endpoints (token exchange/refresh + device + responses API).
async function appWithMockedCodex(
  options: Parameters<typeof mockOpenAiCodexApi>[0] = {},
): Promise<{ app: AgentApp; calls: OpenAiCodexCalls }> {
  temp = await createTempCredentialStore()
  const calls = mockOpenAiCodexApi(options)
  return { app: createAgentApp(), calls }
}

// Issues a real GET against pi's loopback callback server, bypassing the
// global fetch mock (which only knows the provider endpoints).
async function getLoopback(url: URL): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>()
  const req = request(url, (res) => {
    res.resume()
    res.on('end', resolve)
  })
  req.on('error', reject)
  req.end()
  await promise
}

// Simulates the browser half of the flow: the caller already consumed the
// single `auth_url` event pi emitted (asserting its URL), so this redirects
// to that URL's loopback redirect_uri carrying a code and the PKCE state, as
// auth.openai.com would after the user authorizes.
async function completeCodexLoopbackRedirect(url: string, code: string): Promise<void> {
  const authorize = new URL(url)
  const redirect = new URL(authorize.searchParams.get('redirect_uri') ?? 'http://invalid')
  redirect.searchParams.set('code', code)
  redirect.searchParams.set('state', authorize.searchParams.get('state') ?? '')
  await getLoopback(redirect)
}

// Answers the pending login-method select with the given option id (the
// select event itself was already consumed by the caller's assertion).
async function pickLoginMethod(app: AgentApp, option: string): Promise<void> {
  const response = await postJson(app, '/auth/login/select', { option })
  expect(response.status).toBe(204)
}

const CODEX_ACCOUNT = {
  provider: 'openai-codex',
  type: 'oauth',
  key: 'account:chatgpt-acc-1',
  email: 'ada@example.com',
  orgName: 'plus',
}

// The default active selection with exactly one account: that account plus
// the provider's first catalog model (the generated registry's order).
const CODEX_DEFAULT_SELECTION = {
  provider: 'openai-codex',
  account: CODEX_ACCOUNT.key,
  model: 'gpt-5.6-luna',
}

const USER_HI = [{ role: 'user', content: 'Hi' }]

// A stored Codex OAuth account (identity enriched at login, as the
// credential store persists it).
function storedCodexCredential(overrides: Partial<OAuthCredential> = {}): OAuthCredential {
  return {
    type: 'oauth',
    refresh: 'codex-refresh',
    access: codexAccessToken(),
    expires: Date.now() + 3_600_000,
    accountId: 'chatgpt-acc-1',
    orgId: 'chatgpt-acc-1',
    email: 'ada@example.com',
    orgName: 'plus',
    ...overrides,
  }
}

// Seeds accounts and serves them through a fresh session/app.
async function appWithStoredAccounts(
  credentials: { provider: string; credential: OAuthCredential }[],
): Promise<{ app: AgentApp; store: AuthCredentialStore }> {
  temp = await createTempCredentialStore()
  const store = createCredentialStore(temp.path)
  stores.push(store)
  for (const { provider, credential } of credentials) {
    store.upsertAuthCredential(provider, credential)
  }
  return { app: createAgentApp({ session: createSession({ credentialStore: store }) }), store }
}

describe('POST /auth/login (openai-codex browser)', () => {
  it('completes via the browser flow with the JWT-decoded account identity', async () => {
    const { app, calls } = await appWithMockedCodex({
      token: () => codexTokenResponse(codexAccessToken(), 'codex-refresh'),
    })

    const stream = await startLoginStream(app, 'openai-codex')

    // pi's Codex flow opens with the login-method select, forwarded to the
    // gui instead of being hardcoded.
    await expectSelect(stream.events, [
      { id: 'browser', label: 'Browser login (default)' },
      { id: 'device_code', label: 'Device code login (headless)' },
    ])
    await pickLoginMethod(app, 'browser')

    const authUrl = await expectEvent(stream.events, 'auth_url')
    const { url } = JSON.parse(authUrl.data) as { url: string }
    expect(url).toContain('https://auth.openai.com/oauth/authorize')
    expect(url).toContain('redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback')

    // pi races the manual-code prompt in alongside the loopback wait.
    await expectEvent(stream.events, 'paste')
    await completeCodexLoopbackRedirect(url, 'codex-authorization-code')

    const account = await expectDoneAccount(stream.events, CODEX_ACCOUNT)
    expectSseOk(stream.response)

    // The token exchange carried the loopback authorization code.
    expect(calls.tokens[0]).toMatchObject({
      grant_type: 'authorization_code',
      code: 'codex-authorization-code',
    })
    // The done account and the stored account expose only the public
    // provider/type/identity fields — no store row id, no tokens.
    expect(account).toEqual(CODEX_ACCOUNT)
    await expectAccounts(app, [account], CODEX_DEFAULT_SELECTION)
  })

  it('completes via the device-code flow, polling until authorization', async () => {
    const { app, calls } = await appWithMockedCodex({
      usercode: () =>
        Response.json({ device_auth_id: 'device-auth-1', user_code: 'WXYZ-1234', interval: 1 }),
      devicePoll: (_body, index) =>
        index === 0
          ? new Response(null, { status: 403 })
          : Response.json({ authorization_code: 'device-code-1', code_verifier: 'verifier-1' }),
      token: () => codexTokenResponse(codexAccessToken(), 'codex-refresh'),
    })

    const stream = await startLoginStream(app, 'openai-codex')
    await answerLoginSelect(app, stream.events, 'device_code')

    // The device flow announces the user code and where to enter it.
    const deviceCode = await expectEvent(stream.events, 'device_code')
    expect(JSON.parse(deviceCode.data)).toEqual({
      userCode: 'WXYZ-1234',
      verificationUri: DEVICE_VERIFICATION_URI,
      intervalSeconds: 1,
      expiresInSeconds: 15 * 60,
    })

    const account = await expectDoneAccount(stream.events, CODEX_ACCOUNT)

    expect(calls.usercodes[0]).toMatchObject({ client_id: expect.any(String) })
    // The poll carried the issued device auth id and user code, and kept
    // polling through the pending (403) response until authorization.
    expect(calls.devicePolls).toHaveLength(2)
    expect(calls.devicePolls[0]).toEqual({
      device_auth_id: 'device-auth-1',
      user_code: 'WXYZ-1234',
    })
    expect(calls.tokens[0]).toMatchObject({
      grant_type: 'authorization_code',
      code: 'device-code-1',
      code_verifier: 'verifier-1',
      redirect_uri: DEVICE_REDIRECT_URI,
    })
    expect(account).toEqual(CODEX_ACCOUNT)
    await expectAccounts(app, [account], CODEX_DEFAULT_SELECTION)
  })

  it('can be cancelled while the device flow is polling', async () => {
    const { app } = await appWithMockedCodex({
      usercode: () =>
        Response.json({ device_auth_id: 'device-auth-1', user_code: 'WXYZ-1234', interval: 1 }),
      devicePoll: () => new Response(null, { status: 403 }),
    })

    const stream = await startLoginStream(app, 'openai-codex')
    await answerLoginSelect(app, stream.events, 'device_code')
    await expectEvent(stream.events, 'device_code')

    const cancel = await app.request('http://127.0.0.1/auth/login/cancel', { method: 'POST' })
    expect(cancel.status).toBe(204)
    await expectError(stream.events, 'cancelled')
  })

  it('emits an error when the token exchange fails', async () => {
    const { app } = await appWithMockedCodex({
      token: () =>
        new Response('internal error', { status: 500, headers: { 'content-type': 'text/plain' } }),
    })

    const stream = await startLoginStream(app, 'openai-codex')
    await answerLoginSelect(app, stream.events, 'browser')
    const authUrl = await expectEvent(stream.events, 'auth_url')
    const { url } = JSON.parse(authUrl.data) as { url: string }
    await expectEvent(stream.events, 'paste')
    await completeCodexLoopbackRedirect(url, 'codex-authorization-code')
    // pi's Codex flow names the failing operation: "OpenAI Codex token
    // exchange failed (500): ..." (unlike Anthropic's "Token exchange
    // request failed").
    await expectError(stream.events, 'token exchange failed')
  })
})

describe('GET /auth/models (openai-codex catalog)', () => {
  it('lists Codex models only while a Codex account is connected', async () => {
    const { app, store } = await appWithStoredAccounts([])
    const empty = await app.request('http://127.0.0.1/auth/models')
    expect(await empty.json()).toEqual({ providers: [] })

    // Connecting a Codex account unlocks its catalog (and only its catalog).
    store.upsertAuthCredential('openai-codex', storedCodexCredential())
    const catalog = await app.request('http://127.0.0.1/auth/models')
    const { providers } = (await catalog.json()) as {
      providers: { provider: string; models: { id: string }[] }[]
    }
    expect(providers.map((entry) => entry.provider)).toEqual(['openai-codex'])
    expect(providers[0]?.models.map((model) => model.id)).toEqual([
      'gpt-5.6-luna',
      'gpt-5.6-sol',
      'gpt-5.6-terra',
      'gpt-6-astra',
      'gpt-6-luna',
      'gpt-6-sol',
      'gpt-6.1-sol',
      'gpt-6.1-terra',
    ])
  })
})

describe('POST /chat (openai-codex)', () => {
  it('refreshes an expired Codex token transparently before the provider call', async () => {
    const refreshedToken = codexAccessToken({ accountId: 'chatgpt-acc-1' })
    const calls = mockOpenAiCodexApi({
      token: () => codexTokenResponse(refreshedToken, 'codex-refresh-rotated'),
      responses: () => sseResponse(codexReply('fresh')),
    })
    const { app } = await appWithStoredAccounts([
      {
        provider: 'openai-codex',
        credential: storedCodexCredential({ expires: Date.now() - 1000 }),
      },
    ])

    const chat = await startChatStream(app, USER_HI)
    await expectDelta(chat.events, 'fresh')
    const done = await expectDoneText(chat.events, 'fresh')

    // The turn ran on the Codex selection with exact attribution.
    expect(done).toMatchObject({
      provider: 'openai-codex',
      account: CODEX_ACCOUNT.key,
      model: 'gpt-5.6-luna',
    })
    // The refresh hit the Codex token endpoint and the provider call
    // carried the rotated access token.
    expect(calls.tokens[0]).toMatchObject({
      grant_type: 'refresh_token',
      refresh_token: 'codex-refresh',
    })
    expect(calls.responses[0]?.authorization).toBe(`Bearer ${refreshedToken}`)
    expect(calls.responses[0]?.body.model).toBe('gpt-5.6-luna')
  })

  it('surfaces a re-login state when the Codex refresh fails', async () => {
    mockOpenAiCodexApi({
      token: () =>
        Response.json(
          { error: 'invalid_grant', error_description: 'Refresh token expired' },
          { status: 400 },
        ),
    })
    const { app } = await appWithStoredAccounts([
      {
        provider: 'openai-codex',
        credential: storedCodexCredential({ expires: Date.now() - 1000 }),
      },
    ])

    const chat = await postJson(app, '/chat', { messages: USER_HI })
    expect(chat.status).toBe(401)

    const status = await app.request('http://127.0.0.1/auth/status')
    const body = (await status.json()) as {
      accounts: unknown[]
      reLogin: { provider: string; email?: string; cause: string }[]
    }
    expect(body.accounts).toEqual([])
    expect(body.reLogin).toHaveLength(1)
    expect(body.reLogin[0]?.provider).toBe('openai-codex')
    expect(body.reLogin[0]?.email).toBe('ada@example.com')
    expect(body.reLogin[0]?.cause).toContain('invalid_grant')
  })
})

describe('POST /chat (Claude ↔ Codex switching)', () => {
  it('switches the active selection across consecutive turns with exact attribution', async () => {
    const anthropic = new AnthropicMock({
      messages: () => sseResponse(assistantReply('Claude here')),
    })
    const codex = new OpenAiCodexMock({
      responses: () => sseResponse(codexReply('Codex here')),
    })
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        if (url.startsWith('https://chatgpt.com/') || url.startsWith('https://auth.openai.com/')) {
          return codex.handle(input, init)
        }
        return anthropic.handle(input, init)
      }),
    )
    const { app } = await appWithStoredAccounts([
      { provider: 'openai-codex', credential: storedCodexCredential() },
      { provider: 'anthropic', credential: { ...CHAT_CREDENTIAL, email: 'ada@example.com' } },
    ])

    // Turn 1 on Claude.
    const claudeSelection = await postJson(app, '/auth/selection', {
      provider: 'anthropic',
      account: 'email:ada@example.com',
      model: 'claude-fable-5',
    })
    expect(claudeSelection.status).toBe(204)
    const first = await startChatStream(app, USER_HI)
    await expectDelta(first.events, 'Claude here')
    const firstDone = await expectDoneText(first.events, 'Claude here')
    expect(firstDone).toMatchObject({
      provider: 'anthropic',
      account: 'email:ada@example.com',
      model: 'claude-fable-5',
    })

    // Turn 2 on Codex: the gui resends the history with the first turn's
    // attribution, and the active selection applies to the next turn only.
    const codexSelection = await postJson(app, '/auth/selection', {
      provider: 'openai-codex',
      account: CODEX_ACCOUNT.key,
      model: 'gpt-5.6-sol',
    })
    expect(codexSelection.status).toBe(204)
    const history = [
      { role: 'user', content: 'Hi' },
      {
        role: 'assistant',
        content: 'Claude here',
        provider: 'anthropic',
        model: 'claude-fable-5',
      },
      { role: 'user', content: 'Who are you?' },
    ]
    const second = await startChatStream(app, history)
    await expectDelta(second.events, 'Codex here')
    const secondDone = await expectDoneText(second.events, 'Codex here')
    expect(secondDone).toMatchObject({
      provider: 'openai-codex',
      account: CODEX_ACCOUNT.key,
      model: 'gpt-5.6-sol',
    })

    // Each provider call carried its own model and the full attributed
    // conversation; the Codex turn saw the Claude turn's text in history.
    expect(anthropic.messages[0]?.body.model).toBe('claude-fable-5')
    expect(codex.responses[0]?.body.model).toBe('gpt-5.6-sol')
    const sent = (codex.responses[0]?.body.input ?? []) as { role: string; content: unknown }[]
    expect(sent.map((message) => message.role)).toEqual(['user', 'assistant', 'user'])
    expect(JSON.stringify(sent)).toContain('Claude here')
  })
})
