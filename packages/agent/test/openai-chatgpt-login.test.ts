/**
 * Sign in with ChatGPT seams for the `openai` provider (issue #79): pi-ai
 * 1.5.2's real `loginOpenAIChatGPT` flow driven end-to-end in-process —
 * the authorize URL's moko identity (agent name, persisted per-installation
 * host UUID, direct-token scope), the dynamic client registration whose
 * issued client ID must survive on the stored credential, declined and
 * scope-less grants failing visibly, refresh rotation across a recreated
 * session, and the `subscription_sharing_*` Responses API failure paths
 * (terminal, learner-readable, no OAuth loop, no account fallback, no
 * fabricated done). auth.openai.com and api.openai.com are mocked at
 * globalThis.fetch; pi's loopback callback server is driven with real
 * HTTP GETs. Never the excluded openai-codex/backend-api route.
 */

import { readFileSync, statSync } from 'node:fs'
import { request } from 'node:http'

import { createCredentialStore } from '@moko/agent-auth'
import type { OAuthCredential } from '@moko/agent-auth'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test'

import { createAgentServer } from '../src/index'
import type { AgentApp } from '../src/index'
import { chatGptHostIdPath } from '../src/session/login-options'
import { keyFingerprint, loginApiKey } from './accounts/harness'
import { sseResponse, startChatStream } from './chat/helpers'
import { createTempCredentialStore, holdLoopbackPort, postJson } from './helpers'
import type { TempCredentialStore } from './helpers'
import {
  expectDelta,
  expectDoneAccount,
  expectDoneText,
  expectError,
  expectEvent,
  expectProgress,
  expectSseOk,
  startLoginStream,
} from './sse'
import type { SseEvent } from './sse'

const AUTHORIZE_URL = 'https://auth.openai.com/api/accounts/authorize'
const TOKEN_URL = 'https://auth.openai.com/api/accounts/oauth/token'
const RESOURCE = 'https://api.openai.com/v1'
const MODELS_URL = 'https://api.openai.com/v1/models'
const RESPONSES_URL = 'https://api.openai.com/v1/responses'
const DIRECT_TOKEN_SCOPE = 'chatgpt.tokens.use.direct'
const FULL_SCOPE = `openid profile email offline_access resource.invoke ${DIRECT_TOKEN_SCOPE}`
const ISSUED_CLIENT_ID = 'issued-client-id-1'

/** New user turn text for POST /chat (sidecar-owned history). */
const USER_HI = 'Hi'
/** Identity-less public SIWC account. Grounding-eligible until a terminal sharing block. */
const OPENAI_ACCOUNT = {
  provider: 'openai',
  type: 'oauth',
  key: 'oauth',
  groundingEligible: true,
}

/** Unknown-to-pi slug returned by a SIWC account catalog (must still be usable). */
const ACCOUNT_ONLY_MODEL = 'gpt-account-only-slug'

/** Default /v1/models payload for SIWC catalog stubs. */
const DEFAULT_MODELS_BODY = {
  data: [
    { id: 'chat-latest', object: 'model' },
    { id: ACCOUNT_ONLY_MODEL, object: 'model' },
    { id: 'gpt-4.1', object: 'model' },
  ],
}

/** One recorded Responses API request. */
interface ResponsesRequest {
  authorization: string | null
  body: Record<string, unknown>
}

/** One recorded /v1/models request. */
interface ModelsRequest {
  authorization: string | null
}

/** Everything the mocked OpenAI endpoints observed, live. */
interface ChatGptCalls {
  /** Token endpoint request bodies (form-decoded). */
  readonly tokens: Record<string, unknown>[]
  /** Responses API requests, one per attempt. */
  readonly responses: ResponsesRequest[]
  /** Official /v1/models list requests (SIWC catalog). */
  readonly models: ModelsRequest[]
}

interface ChatGptMockOptions {
  /** Produces the token endpoint response for each form-decoded body. */
  token?: (body: Record<string, unknown>) => Response | Promise<Response>
  /** Produces the Responses API response for each request. */
  responses?: (request: ResponsesRequest, index: number) => Response | Promise<Response>
  /** Produces the /v1/models response for each request (default DEFAULT_MODELS_BODY). */
  models?: (request: ModelsRequest, index: number) => Response | Promise<Response>
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input
  }
  return input instanceof URL ? input.href : input.url
}

// Mocks globalThis.fetch so the Sign in with ChatGPT token endpoint, the
// official /v1/models catalog, and the public Responses API are handled
// locally; every other URL fails the test.
function mockChatGptApi(options: ChatGptMockOptions = {}): ChatGptCalls {
  const calls: ChatGptCalls = { tokens: [], responses: [], models: [] }
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit): Response | Promise<Response> => {
      const url = requestUrl(input)
      if (url === TOKEN_URL) {
        const body = Object.fromEntries(new URLSearchParams(String(init?.body)))
        calls.tokens.push(body)
        return (
          options.token?.(body) ?? chatGptTokenResponse('chatgpt-access-1', 'chatgpt-refresh-1')
        )
      }
      if (url === MODELS_URL || url.startsWith(`${MODELS_URL}?`)) {
        const recorded: ModelsRequest = {
          authorization: new Headers(init?.headers).get('authorization'),
        }
        calls.models.push(recorded)
        return (
          options.models?.(recorded, calls.models.length - 1) ?? Response.json(DEFAULT_MODELS_BODY)
        )
      }
      if (url === RESPONSES_URL) {
        const recorded: ResponsesRequest = {
          authorization: new Headers(init?.headers).get('authorization'),
          body: JSON.parse(String(init?.body)) as Record<string, unknown>,
        }
        calls.responses.push(recorded)
        if (!options.responses) {
          throw new Error('unexpected fetch: responses endpoint')
        }
        return options.responses(recorded, calls.responses.length - 1)
      }
      throw new Error(`unexpected fetch: ${url}`)
    }),
  )
  return calls
}

// A successful token endpoint response in the SIWC contract: direct-token
// scope plus the ID token presence check pi performs on the exchange.
function chatGptTokenResponse(
  access: string,
  refresh: string,
  overrides: Record<string, unknown> = {},
): Response {
  return Response.json({
    access_token: access,
    refresh_token: refresh,
    id_token: 'header.payload.signature',
    expires_in: 3600,
    scope: FULL_SCOPE,
    ...overrides,
  })
}

// One SSE frame of a Responses API stream.
function frame(name: string, data: Record<string, unknown>): string {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`
}

// A canned successful Responses API reply: created, one message item whose
// text arrives as the given deltas, then response.completed.
function chatGptReply(...deltas: string[]): string {
  const text = deltas.join('')
  return [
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
    frame('response.completed', {
      type: 'response.completed',
      response: {
        id: 'resp_test',
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
        usage: { input_tokens: 8, output_tokens: 4, total_tokens: 12 },
      },
    }),
  ].join('')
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

/** A consumed login stream plus its parsed authorize URL. */
interface ChatGptLoginStream {
  stream: { response: Response; events: AsyncGenerator<SseEvent> }
  authorize: URL
}

// Starts the openai login and consumes the auth_url + paste events,
// returning the parsed authorize URL for assertions and redirect driving.
async function startChatGptLogin(app: AgentApp): Promise<ChatGptLoginStream> {
  const stream = await startLoginStream(app, 'openai')
  const authUrl = await expectEvent(stream.events, 'auth_url')
  const { url } = JSON.parse(authUrl.data) as { url: string }
  await expectEvent(stream.events, 'paste')
  return { stream, authorize: new URL(url) }
}

// Simulates the browser half of the flow: redirects pi's loopback callback
// with the authorization code, the PKCE state, and the dynamically issued
// client ID, as auth.openai.com does after consent.
async function completeChatGptRedirect(
  authorize: URL,
  result: { code: string; clientId: string } | { error: string },
): Promise<void> {
  const redirect = new URL(authorize.searchParams.get('redirect_uri') ?? 'http://invalid')
  redirect.searchParams.set('state', authorize.searchParams.get('state') ?? '')
  if ('error' in result) {
    redirect.searchParams.set('error', result.error)
  } else {
    redirect.searchParams.set('code', result.code)
    redirect.searchParams.set('client_id', result.clientId)
  }
  await getLoopback(redirect)
}

// Completes a full mocked login on the app and asserts the done account.
async function loginChatGpt(app: AgentApp, clientId = ISSUED_CLIENT_ID): Promise<void> {
  const { stream, authorize } = await startChatGptLogin(app)
  await completeChatGptRedirect(authorize, { code: 'chatgpt-authorization-code', clientId })
  await expectProgress(stream.events, 'Exchanging authorization code')
  await expectDoneAccount(stream.events, OPENAI_ACCOUNT)
  expectSseOk(stream.response)
}

// The stored openai credential row (via a fresh store handle on the pinned
// temp database), for asserting non-public fields like the issued client ID.
function storedOpenAiCredential(path: string): OAuthCredential {
  const store = createCredentialStore(path)
  try {
    const [row] = store.listAuthCredentials('openai')
    if (!row || row.credential.type !== 'oauth') {
      throw new Error('expected a stored openai OAuth credential')
    }
    return row.credential
  } finally {
    store.close()
  }
}

let temp = undefined as TempCredentialStore | undefined

afterEach(async () => {
  vi.unstubAllGlobals()
  await temp?.cleanup()
  temp = undefined
})

// pi's SIWC flow binds loopback port 1455, shared with the openai-codex
// browser-login tests in another worker.
let releaseLoopback: (() => Promise<void>) | undefined
beforeAll(async () => {
  releaseLoopback = await holdLoopbackPort(1455)
})
afterAll(async () => {
  await releaseLoopback?.()
})

// Pins the credential store to a fresh temp file and boots an app over it.
async function freshApp(options: ChatGptMockOptions = {}): Promise<{
  app: AgentApp
  calls: ChatGptCalls
  path: string
}> {
  temp = await createTempCredentialStore({ suffix: 'moko-chatgpt-login-' })
  const calls = mockChatGptApi(options)
  return { app: createAgentServer(), calls, path: temp.path }
}

describe('openai Sign in with ChatGPT login', () => {
  it('carries the Moko identity, persisted host UUID, and direct-token scope', async () => {
    const { app, calls, path } = await freshApp({
      token: () => chatGptTokenResponse('chatgpt-access-1', 'chatgpt-refresh-1'),
    })
    const { stream, authorize } = await startChatGptLogin(app)

    // Dynamic registration: the fixed registration client id, moko's agent
    // name hint, the persisted installation UUID, and the direct-token scope.
    expect(`${authorize.origin}${authorize.pathname}`).toBe(AUTHORIZE_URL)
    const params = authorize.searchParams
    expect(params.get('client_id')).toBe('dynamic_agent_client')
    expect(params.get('agent_name_hint')).toBe('Moko')
    expect(params.get('scope')?.split(' ')).toContain(DIRECT_TOKEN_SCOPE)

    // The host id in the URL is the persisted per-installation UUID, stored
    // owner-only next to the credential database.
    const hostId = params.get('ext_agent_host_id')
    expect(hostId).toMatch(/^urn:uuid:[0-9a-f-]{36}$/u)
    const hostIdPath = chatGptHostIdPath()
    expect(hostIdPath.startsWith(path.slice(0, path.lastIndexOf('/')))).toBe(true)
    expect(readFileSync(hostIdPath, 'utf8').trim()).toBe(hostId?.slice('urn:uuid:'.length))
    expect(statSync(hostIdPath).mode & 0o777).toBe(0o600)

    await completeChatGptRedirect(authorize, {
      code: 'chatgpt-authorization-code',
      clientId: ISSUED_CLIENT_ID,
    })
    await expectProgress(stream.events, 'Exchanging authorization code')
    await expectDoneAccount(stream.events, OPENAI_ACCOUNT)

    // The token exchange ran under the issued (not the registration) client
    // id, and the stored credential retains it for refresh/reauthorization.
    expect(calls.tokens[0]).toMatchObject({
      grant_type: 'authorization_code',
      client_id: ISSUED_CLIENT_ID,
      code: 'chatgpt-authorization-code',
      resource: RESOURCE,
    })
    expect(storedOpenAiCredential(path)).toMatchObject({
      type: 'oauth',
      clientId: ISSUED_CLIENT_ID,
      refresh: 'chatgpt-refresh-1',
    })
  })

  it('reuses the persisted host UUID across a second login in a new session', async () => {
    const { app, calls } = await freshApp({
      token: () => chatGptTokenResponse('chatgpt-access-1', 'chatgpt-refresh-1'),
    })
    const first = await startChatGptLogin(app)
    const firstHostId = first.authorize.searchParams.get('ext_agent_host_id')
    await completeChatGptRedirect(first.authorize, {
      code: 'chatgpt-authorization-code',
      clientId: ISSUED_CLIENT_ID,
    })
    await expectProgress(first.stream.events, 'Exchanging authorization code')
    await expectDoneAccount(first.stream.events, OPENAI_ACCOUNT)

    // A second login on a freshly booted session (same installation)
    // presents the identical agent host id — no re-registration identity.
    const secondApp = createAgentServer()
    const second = await startChatGptLogin(secondApp)
    expect(second.authorize.searchParams.get('ext_agent_host_id')).toBe(firstHostId)
    await completeChatGptRedirect(second.authorize, {
      code: 'chatgpt-authorization-code-2',
      clientId: 'issued-client-id-2',
    })
    await expectProgress(second.stream.events, 'Exchanging authorization code')
    await expectDoneAccount(second.stream.events, OPENAI_ACCOUNT)
    expect(calls.tokens[1]).toMatchObject({ client_id: 'issued-client-id-2' })
  })

  it('fails visibly when the learner declines consent', async () => {
    const { app, calls } = await freshApp()
    const { stream, authorize } = await startChatGptLogin(app)
    await completeChatGptRedirect(authorize, { error: 'access_denied' })
    await expectError(stream.events, 'access_denied')
    // No token exchange, no stored account: the decline is terminal.
    expect(calls.tokens).toHaveLength(0)
    const status = await app.request('http://127.0.0.1/auth/status')
    const { accounts } = (await status.json()) as { accounts: unknown[] }
    expect(accounts).toEqual([])
  })

  it('fails visibly when the grant is missing the direct-token scope', async () => {
    const { app } = await freshApp({
      token: () =>
        chatGptTokenResponse('chatgpt-access-1', 'chatgpt-refresh-1', {
          scope: 'openid profile email offline_access resource.invoke',
        }),
    })
    const { stream, authorize } = await startChatGptLogin(app)
    await completeChatGptRedirect(authorize, {
      code: 'chatgpt-authorization-code',
      clientId: ISSUED_CLIENT_ID,
    })
    await expectProgress(stream.events, 'Exchanging authorization code')
    await expectError(stream.events, DIRECT_TOKEN_SCOPE)
    const status = await app.request('http://127.0.0.1/auth/status')
    const { accounts } = (await status.json()) as { accounts: unknown[] }
    expect(accounts).toEqual([])
  })
})

describe('openai Sign in with ChatGPT session and failure paths', () => {
  it('rotates the refresh token under the issued client ID across a recreated session', async () => {
    // expires_in below pi's 3-minute expiry margin: the stored credential
    // is already expired, so the next provider call must refresh first.
    const { app, calls, path } = await freshApp({
      token: (body) =>
        body.grant_type === 'refresh_token'
          ? chatGptTokenResponse('chatgpt-access-rotated', 'chatgpt-refresh-rotated')
          : chatGptTokenResponse('chatgpt-access-1', 'chatgpt-refresh-1', { expires_in: 60 }),
      responses: () => sseResponse(chatGptReply('fresh')),
    })
    await loginChatGpt(app)

    // A recreated session (new process equivalent) over the same store.
    const restarted = createAgentServer()
    const chat = await startChatStream(restarted, USER_HI)
    await expectDelta(chat.events, 'fresh')
    // The response.completed fixture is the turn's success: a terminal
    // done carrying the full reply text.
    await expectDoneText(chat.events, 'fresh')

    expect(calls.tokens[1]).toMatchObject({
      grant_type: 'refresh_token',
      client_id: ISSUED_CLIENT_ID,
      refresh_token: 'chatgpt-refresh-1',
      resource: RESOURCE,
    })
    // The one public Responses request ran on the rotated access token and
    // asked for a streamed, non-persisted reply (store:false, stream:true).
    expect(calls.responses).toHaveLength(1)
    expect(calls.responses[0]?.authorization).toBe('Bearer chatgpt-access-rotated')
    expect(calls.responses[0]?.body).toMatchObject({ store: false, stream: true })
    expect(storedOpenAiCredential(path)).toMatchObject({
      refresh: 'chatgpt-refresh-rotated',
      clientId: ISSUED_CLIENT_ID,
    })
  })

  it('treats subscription_sharing_user_not_eligible as terminal — no OAuth loop, no fallback', async () => {
    const { app, calls, path } = await freshApp({
      responses: () =>
        Response.json(
          {
            error: {
              code: 'subscription_sharing_user_not_eligible',
              message: 'This ChatGPT account is not eligible for subscription sharing.',
            },
          },
          { status: 403 },
        ),
    })
    await loginChatGpt(app)
    const hostIdAfterLogin = readFileSync(chatGptHostIdPath(), 'utf8').trim()

    const chat = await startChatStream(app, USER_HI)
    await expectError(chat.events, 'subscription_sharing_user_not_eligible')
    // The stream ends after the error: no done event is fabricated.
    const remaining: SseEvent[] = []
    for await (const event of chat.events) {
      remaining.push(event)
    }
    expect(remaining).toEqual([])

    // Terminal: exactly one provider attempt, zero token-endpoint calls (no
    // refresh/reauth loop), and no silent fallback — the account list is
    // unchanged and nothing is queued for re-login.
    expect(calls.responses).toHaveLength(1)
    expect(calls.tokens).toHaveLength(1) // the login exchange only
    expect(calls.tokens[0]).toMatchObject({ grant_type: 'authorization_code' })
    const status = await app.request('http://127.0.0.1/auth/status')
    const body = (await status.json()) as { accounts: unknown[]; reLogin: unknown[] }
    expect(body.accounts).toEqual([{ ...OPENAI_ACCOUNT, groundingEligible: false }])
    expect(body.reLogin).toEqual([])
    expect(storedOpenAiCredential(path)).toMatchObject({ type: 'oauth' })
    expect(readFileSync(chatGptHostIdPath(), 'utf8').trim()).toBe(hostIdAfterLogin)
  })

  it('keeps emitted deltas and fabricates no done when the usage limit hits mid-stream', async () => {
    const { app, calls } = await freshApp({
      responses: () =>
        sseResponse(
          [
            frame('response.created', { type: 'response.created', response: { id: 'resp_test' } }),
            frame('response.output_item.added', {
              type: 'response.output_item.added',
              output_index: 0,
              item: { type: 'message', content: [{ type: 'output_text', text: '' }] },
            }),
            frame('response.output_text.delta', {
              type: 'response.output_text.delta',
              output_index: 0,
              content_index: 0,
              delta: 'Hello',
            }),
            frame('response.output_text.delta', {
              type: 'response.output_text.delta',
              output_index: 0,
              content_index: 0,
              delta: ' world',
            }),
            frame('error', {
              type: 'error',
              code: 'subscription_sharing_usage_limit_exceeded',
              message: 'Your ChatGPT plan usage limit has been reached.',
            }),
          ].join(''),
        ),
    })
    await loginChatGpt(app)

    const chat = await startChatStream(app, USER_HI)
    // The deltas emitted before the failure reached the client...
    await expectDelta(chat.events, 'Hello')
    await expectDelta(chat.events, ' world')
    // ...then the learner-readable failure, and nothing else: the local
    // work survives, no done event is fabricated, no retry is attempted.
    // The OpenAI SDK throws on an SSE `event: error` frame before pi's
    // in-stream handler, so the learner sees the provider's own message.
    await expectError(chat.events, 'usage limit has been reached')
    const remaining: SseEvent[] = []
    for await (const event of chat.events) {
      remaining.push(event)
    }
    expect(remaining).toEqual([])
    expect(calls.responses).toHaveLength(1)
    expect(calls.tokens).toHaveLength(1) // the login exchange only
  })

  it('treats response.incomplete (max_output_tokens) as a failure — prior deltas kept, no done', async () => {
    // pi-ai maps a Responses `response.incomplete` terminal to stopReason
    // 'length'; on the SIWC route only `response.completed` is a success.
    const { app, calls } = await freshApp({
      responses: () =>
        sseResponse(
          [
            frame('response.created', {
              type: 'response.created',
              response: { id: 'resp_test' },
            }),
            frame('response.output_item.added', {
              type: 'response.output_item.added',
              output_index: 0,
              item: { type: 'message', content: [{ type: 'output_text', text: '' }] },
            }),
            frame('response.output_text.delta', {
              type: 'response.output_text.delta',
              output_index: 0,
              content_index: 0,
              delta: 'Partial',
            }),
            frame('response.incomplete', {
              type: 'response.incomplete',
              response: {
                id: 'resp_test',
                status: 'incomplete',
                incomplete_details: { reason: 'max_output_tokens' },
                output: [{ type: 'message', content: [{ type: 'output_text', text: 'Partial' }] }],
                usage: { input_tokens: 8, output_tokens: 4, total_tokens: 12 },
              },
            }),
          ].join(''),
        ),
    })
    await loginChatGpt(app)

    const chat = await startChatStream(app, USER_HI)
    // The delta emitted before the truncation reached the client...
    await expectDelta(chat.events, 'Partial')
    // ...then the learner-readable failure, and nothing else: no done is
    // fabricated from the incomplete terminal, no retry is attempted.
    await expectError(chat.events, 'before completing')
    const remaining: SseEvent[] = []
    for await (const event of chat.events) {
      remaining.push(event)
    }
    expect(remaining).toEqual([])
    expect(calls.responses).toHaveLength(1)
    expect(calls.tokens).toHaveLength(1) // the login exchange only
  })

  it('reports re-login when the stored credential refresh is revoked (invalid_grant)', async () => {
    // expires_in below pi's expiry margin: the stored credential is
    // already expired, so the chat turn must refresh first — and the
    // refresh grant is dead (invalid_grant: the learner revoked access).
    const { app, calls } = await freshApp({
      token: (body) =>
        body.grant_type === 'refresh_token'
          ? Response.json(
              { error: 'invalid_grant', error_description: 'Refresh token revoked' },
              { status: 400 },
            )
          : chatGptTokenResponse('chatgpt-access-1', 'chatgpt-refresh-1', { expires_in: 60 }),
    })
    await loginChatGpt(app)

    // A recreated session (new process equivalent) over the same store.
    const restarted = createAgentServer()
    const chat = await startChatStream(restarted, USER_HI)
    // The definitive refresh failure soft-disabled the only account: the
    // turn never runs, so the learner gets the sign-in JSON, not a stream.
    expect(chat.response.status).toBe(401)
    const chatBody = (await chat.response.json()) as { error: string }
    expect(chatBody.error).toContain('sign in')

    // No Responses call, no done, no silent account fallback: exactly one
    // refresh attempt, and the account list is empty.
    expect(calls.responses).toHaveLength(0)
    expect(calls.tokens).toHaveLength(2)
    expect(calls.tokens[1]).toMatchObject({ grant_type: 'refresh_token' })
    // The learner-visible state names the dead account and its cause: only
    // a re-login recovers it.
    const status = await restarted.request('http://127.0.0.1/auth/status')
    const body = (await status.json()) as {
      accounts: unknown[]
      reLogin: { provider: string; cause: string }[]
    }
    expect(body.accounts).toEqual([])
    expect(body.reLogin).toHaveLength(1)
    expect(body.reLogin[0]).toMatchObject({ provider: 'openai' })
    expect(body.reLogin[0]?.cause).toBe('oauth_refresh_failed')
  })
})

/** Picker catalog entry shape from GET /auth/models. */
interface CatalogEntry {
  provider: string
  account?: string
  models: { id: string; name: string }[]
}

async function pickerCatalog(app: AgentApp): Promise<CatalogEntry[]> {
  const response = await app.request('http://127.0.0.1/auth/models')
  expect(response.status).toBe(200)
  const body = (await response.json()) as { providers: CatalogEntry[] }
  return body.providers
}

async function authStatus(app: AgentApp): Promise<{
  accounts: { provider: string; type: string; key: string }[]
  selection: { provider: string; account: string; model: string } | null
}> {
  const response = await app.request('http://127.0.0.1/auth/status')
  expect(response.status).toBe(200)
  return (await response.json()) as {
    accounts: { provider: string; type: string; key: string }[]
    selection: { provider: string; account: string; model: string } | null
  }
}

describe('openai Sign in with ChatGPT account catalog (#100)', () => {
  it('reflects /v1/models under the SIWC bearer, defaults past chat-latest, and sends unknown slugs', async () => {
    const { app, calls } = await freshApp({
      responses: () => sseResponse(chatGptReply('from-account-catalog')),
    })
    await loginChatGpt(app)

    const catalog = await pickerCatalog(app)
    expect(calls.models.length).toBeGreaterThanOrEqual(1)
    expect(calls.models[0]?.authorization).toBe('Bearer chatgpt-access-1')

    const scoped = catalog.find(
      (entry) => entry.provider === 'openai' && entry.account === OPENAI_ACCOUNT.key,
    )
    expect(scoped).toBeDefined()
    const ids = scoped?.models.map((model) => model.id) ?? []
    expect(ids).toEqual(expect.arrayContaining(['chat-latest', ACCOUNT_ONLY_MODEL, 'gpt-4.1']))
    // One openai row only: account-scoped, not a duplicate provider-wide twin.
    expect(catalog.filter((entry) => entry.provider === 'openai')).toHaveLength(1)

    const status = await authStatus(app)
    expect(status.selection).toEqual({
      provider: 'openai',
      account: OPENAI_ACCOUNT.key,
      model: ACCOUNT_ONLY_MODEL,
    })

    const chat = await startChatStream(app, USER_HI)
    await expectDelta(chat.events, 'from-account-catalog')
    const doneBody = await expectDoneText(chat.events, 'from-account-catalog')
    expect(doneBody).toMatchObject({
      model: ACCOUNT_ONLY_MODEL,
      provider: 'openai',
      account: OPENAI_ACCOUNT.key,
    })
    expect(calls.responses).toHaveLength(1)
    expect(calls.responses[0]?.authorization).toBe('Bearer chatgpt-access-1')
    expect(calls.responses[0]?.body).toMatchObject({ model: ACCOUNT_ONLY_MODEL })
  })

  it('rejects selecting a model outside the account catalog', async () => {
    const { app } = await freshApp()
    await loginChatGpt(app)

    const response = await postJson(app, '/auth/selection', {
      provider: 'openai',
      account: OPENAI_ACCOUNT.key,
      model: 'not-in-account-catalog',
    })
    expect(response.status).toBeGreaterThanOrEqual(400)
    const status = await authStatus(app)
    expect(status.selection?.model).toBe(ACCOUNT_ONLY_MODEL)
  })

  it('keeps the static openai catalog for API-key accounts (no /v1/models)', async () => {
    const { app, calls } = await freshApp()
    const account = await loginApiKey(app, 'openai', 'sk-test-openai-key')

    expect(calls.models).toHaveLength(0)
    const catalog = await pickerCatalog(app)
    expect(calls.models).toHaveLength(0)
    const entry = catalog.find((candidate) => candidate.provider === 'openai')
    expect(entry?.account).toBeUndefined()
    const ids = entry?.models.map((model) => model.id) ?? []
    expect(ids).toContain('chat-latest')
    expect(ids).not.toContain(ACCOUNT_ONLY_MODEL)

    const status = await authStatus(app)
    expect(status.selection).toEqual({
      provider: 'openai',
      account: String(account.key),
      model: 'chat-latest',
    })
  })

  it('does not apply a removed account’s catalog to the remaining API-key account', async () => {
    const { promise: started, resolve: markStarted } = Promise.withResolvers<void>()
    const { promise: release, resolve: releaseCatalog } = Promise.withResolvers<void>()
    let delayCatalog = false
    const { app } = await freshApp({
      models: async () => {
        if (!delayCatalog) {
          return Response.json(DEFAULT_MODELS_BODY)
        }
        markStarted()
        await release
        return Response.json({ data: [{ id: 'removed-account-only' }] })
      },
    })
    await loginChatGpt(app)
    const apiKey = await loginApiKey(app, 'openai', 'sk-remaining-openai')
    const persist = await postJson(app, '/auth/selection', {
      provider: 'openai',
      account: OPENAI_ACCOUNT.key,
      model: ACCOUNT_ONLY_MODEL,
    })
    expect(persist.status).toBe(204)

    delayCatalog = true
    const pendingStatus = authStatus(app)
    await started
    try {
      const removed = await postJson(app, '/auth/accounts/delete', {
        provider: 'openai',
        account: OPENAI_ACCOUNT.key,
      })
      expect(removed.status).toBe(204)
    } finally {
      releaseCatalog()
    }
    expect((await pendingStatus).selection).toEqual({
      provider: 'openai',
      account: String(apiKey.key),
      model: 'chat-latest',
    })
  })

  it('keeps status selection and returns 502 when /v1/models is temporarily down', async () => {
    // A transient catalog failure must not look like "select a model" (409):
    // keep a persisted selection on status, refuse the turn with 502, never
    // hit Responses, and omit the SIWC account from the picker (no static
    // openai fallback).
    let modelsDown = false
    const { app, calls } = await freshApp({
      models: () =>
        modelsDown
          ? new Response('unavailable', { status: 503 })
          : Response.json(DEFAULT_MODELS_BODY),
    })
    await loginChatGpt(app)

    // Persist the default so status can keep it when the live catalog fails.
    const persist = await postJson(app, '/auth/selection', {
      provider: 'openai',
      account: OPENAI_ACCOUNT.key,
      model: ACCOUNT_ONLY_MODEL,
    })
    expect(persist.status).toBe(204)
    const before = await authStatus(app)
    expect(before.selection).toEqual({
      provider: 'openai',
      account: OPENAI_ACCOUNT.key,
      model: ACCOUNT_ONLY_MODEL,
    })
    const modelsAfterSetup = calls.models.length

    modelsDown = true
    const status = await authStatus(app)
    expect(status.selection).toEqual(before.selection)
    expect(status.accounts).toEqual([OPENAI_ACCOUNT])
    // One catalog probe for status resolve — not a second identical retry.
    expect(calls.models.length).toBe(modelsAfterSetup + 1)

    const modelsBeforeChat = calls.models.length
    const chat = await startChatStream(app, USER_HI)
    expect(chat.response.status).toBe(502)
    const body = (await chat.response.json()) as { error: string }
    expect(body.error).toBe('model catalog temporarily unavailable')
    expect(calls.responses).toHaveLength(0)
    // prepareTurn resolves once; no duplicate failed lookup in that resolve.
    expect(calls.models.length).toBe(modelsBeforeChat + 1)

    // Picker omits the unavailable SIWC account; no static openai fallback.
    const catalog = await pickerCatalog(app)
    expect(catalog.filter((entry) => entry.provider === 'openai')).toHaveLength(0)
  })

  it('reports re-login when still-valid SIWC access gets 401 from /v1/models and refresh is revoked', async () => {
    // Access expiry is still in the future (default expires_in 3600), so the
    // catalog path would otherwise skip refresh — until /v1/models 401s and
    // forces rejectedAccess through the durable refresher. A dead grant must
    // surface re-login rather than leave the account stranded before chat.
    const { app, calls } = await freshApp({
      token: (body) =>
        body.grant_type === 'refresh_token'
          ? Response.json(
              { error: 'invalid_grant', error_description: 'Refresh token revoked' },
              { status: 400 },
            )
          : chatGptTokenResponse('chatgpt-access-1', 'chatgpt-refresh-1'),
      models: () =>
        Response.json(
          {
            error: { message: 'Invalid authentication credentials', type: 'invalid_request_error' },
          },
          { status: 401 },
        ),
    })
    await loginChatGpt(app)

    const catalog = await pickerCatalog(app)
    expect(catalog.filter((entry) => entry.provider === 'openai')).toHaveLength(0)

    // One models probe under the still-fresh access token, then one forced
    // refresh that dies on invalid_grant — no second models attempt.
    expect(calls.models).toHaveLength(1)
    expect(calls.models[0]?.authorization).toBe('Bearer chatgpt-access-1')
    expect(calls.tokens).toHaveLength(2)
    expect(calls.tokens[1]).toMatchObject({ grant_type: 'refresh_token' })
    expect(calls.responses).toHaveLength(0)

    const status = await app.request('http://127.0.0.1/auth/status')
    const body = (await status.json()) as {
      accounts: unknown[]
      reLogin: { provider: string; cause: string }[]
    }
    expect(body.accounts).toEqual([])
    expect(body.reLogin).toHaveLength(1)
    expect(body.reLogin[0]).toMatchObject({ provider: 'openai' })
    expect(body.reLogin[0]?.cause).toBe('oauth_refresh_failed')
  })

  it('switches selection between SIWC and API-key openai accounts without leaking catalogs', async () => {
    const { app, calls } = await freshApp({
      responses: () => sseResponse(chatGptReply('switched')),
    })
    await loginChatGpt(app)
    const apiKeyAccount = await loginApiKey(app, 'openai', 'sk-test-openai-key')
    const apiKey = String(apiKeyAccount.key)

    const catalog = await pickerCatalog(app)
    const oauthEntry = catalog.find(
      (entry) => entry.provider === 'openai' && entry.account === OPENAI_ACCOUNT.key,
    )
    const keyEntry = catalog.find(
      (entry) => entry.provider === 'openai' && entry.account === undefined,
    )
    expect(oauthEntry?.models.map((model) => model.id)).toEqual(
      expect.arrayContaining([ACCOUNT_ONLY_MODEL]),
    )
    expect(keyEntry?.models.map((model) => model.id)).toContain('chat-latest')
    expect(keyEntry?.models.map((model) => model.id)).not.toContain(ACCOUNT_ONLY_MODEL)

    const toKey = await postJson(app, '/auth/selection', {
      provider: 'openai',
      account: apiKey,
      model: 'chat-latest',
    })
    expect(toKey.status).toBe(204)
    expect((await authStatus(app)).selection).toEqual({
      provider: 'openai',
      account: apiKey,
      model: 'chat-latest',
    })

    const back = await postJson(app, '/auth/selection', {
      provider: 'openai',
      account: OPENAI_ACCOUNT.key,
      model: 'gpt-4.1',
    })
    expect(back.status).toBe(204)
    expect((await authStatus(app)).selection).toEqual({
      provider: 'openai',
      account: OPENAI_ACCOUNT.key,
      model: 'gpt-4.1',
    })

    const chat = await startChatStream(app, USER_HI)
    await expectDelta(chat.events, 'switched')
    await expectDoneText(chat.events, 'switched')
    expect(calls.responses[0]?.body).toMatchObject({ model: 'gpt-4.1' })
    expect(keyFingerprint('sk-test-openai-key')).toBe(apiKey)
  })
})
