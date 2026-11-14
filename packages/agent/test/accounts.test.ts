import { createHash } from 'node:crypto'

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createAgentApp } from '../src/index'
import type { AgentApp } from '../src/index'
import { assistantReply, sseResponse } from './chat-helpers'
import {
  bootstrapResponse,
  completePasteLogin,
  createTempCredentialStore,
  expectAccounts,
  postJson,
  tokenResponse,
} from './helpers'
import type { TempCredentialStore } from './helpers'
import {
  expectDelta,
  expectDoneAccount,
  expectDoneText,
  expectEvent,
  expectProgress,
  expectSseOk,
  readSse,
} from './sse'
import type { SseEvent } from './sse'

/**
 * Seam tests for multi-account management and API-key providers (spec #21,
 * ticket #29): the real Hono app in-process over a temp-file credential
 * store, pi's real login flows with claude.ai mocked at globalThis.fetch,
 * and behavior asserted only through the sidecar's HTTP surface — account
 * listing, selection, deletion re-homing, picker catalog, and chat turns.
 */

const TOKEN_URL = 'https://platform.claude.com/v1/oauth/token'
const BOOTSTRAP_URL = 'https://api.anthropic.com/api/claude_cli/bootstrap'
const MESSAGES_URL = 'https://api.anthropic.com/v1/messages'
const CHAT_MODEL = 'claude-fable-5'

let temp = undefined as TempCredentialStore | undefined

afterEach(async () => {
  vi.unstubAllGlobals()
  await temp?.cleanup()
  temp = undefined
})

async function tempStore(): Promise<void> {
  temp = await createTempCredentialStore({ suffix: 'moko-accounts-' })
}

function requestUrl(input: RequestInfo | URL): string {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  // The Anthropic SDK appends beta query flags; match on the path only.
  return raw.split('?')[0]
}

/** Live controls for the mocked claude.ai / Anthropic endpoints. */
interface LoginIdentity {
  /** The identity (email) the next token exchange + bootstrap report. */
  email: string
  /** Set to rotate the tokens reported for `email`. */
  rotated: boolean
}

/** Everything the mock observed, live. */
interface ApiCalls {
  /** Recorded messages endpoint Authorization headers. */
  readonly authorizations: string[]
  /** Recorded chat request bodies. */
  readonly chatBodies: Record<string, unknown>[]
}

/**
 * Mocks globalThis.fetch so the Anthropic token, bootstrap-identity, and
 * messages endpoints are handled locally; every other URL fails the test.
 * Token/bootstrap answers follow `identity` (each login reports its own
 * account); messages replies succeed with a canned assistant reply.
 *
 * @param {LoginIdentity} identity - the live identity controls.
 * @returns {ApiCalls} the observed requests, live.
 */
function mockAccountApi(identity: LoginIdentity): ApiCalls {
  const calls: ApiCalls = { authorizations: [], chatBodies: [] }
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit): Response => {
      const url = requestUrl(input)
      if (url === TOKEN_URL) {
        // Realistic OAuth access tokens: pi's Anthropic client only sends
        // Bearer auth for tokens carrying the sk-ant-oat OAuth marker.
        return tokenResponse(
          identity.rotated
            ? `sk-ant-oat-${identity.email}-rotated-access`
            : `sk-ant-oat-${identity.email}-live-access`,
          `${identity.email}-refresh`,
        )
      }
      if (url.startsWith(BOOTSTRAP_URL)) {
        return bootstrapResponse(identity.email)
      }
      if (url === MESSAGES_URL) {
        calls.authorizations.push(new Headers(init?.headers).get('authorization') ?? '')
        calls.chatBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
        return sseResponse(assistantReply('hello from moko'))
      }
      throw new Error(`unexpected fetch: ${url}`)
    }),
  )
  return calls
}

/** The account shape a login with the given email produces. */
function anthropicAccount(email: string): Record<string, unknown> {
  return {
    provider: 'anthropic',
    type: 'oauth',
    key: `email:${email}|org:org-uuid-1`,
    email,
    orgName: 'Example Org',
  }
}

// Opens POST /auth/login with a JSON body and the parsed event stream.
async function startJsonLoginStream(
  app: AgentApp,
  body: unknown,
): Promise<{
  response: Response
  events: AsyncGenerator<SseEvent>
}> {
  const response = await app.request('http://127.0.0.1/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { response, events: readSse(response.body as ReadableStream<Uint8Array>) }
}

// Drives one mocked Anthropic paste login through to its done account.
async function loginAnthropic(
  app: AgentApp,
  expected: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const stream = await startJsonLoginStream(app, { provider: 'anthropic', type: 'oauth' })
  expectSseOk(stream.response)
  await completePasteLogin(app, stream.events, `code-${String(expected.email ?? '')}`)
  // pi reports the token exchange as progress between the paste and done
  // (same wire contract as auth.test.ts's loginToDone).
  await expectProgress(stream.events, 'Exchanging')
  return expectDoneAccount(stream.events, expected)
}

// The non-secret public fingerprint the sidecar derives from an API key.
function keyFingerprint(key: string): string {
  return `key:${createHash('sha256').update(key).digest('hex').slice(0, 16)}`
}

// Drives one API-key login through the paste prompt to its done account.
async function loginApiKey(
  app: AgentApp,
  provider: string,
  key: string,
): Promise<Record<string, unknown>> {
  const stream = await startJsonLoginStream(app, { provider, type: 'api_key' })
  expectSseOk(stream.response)
  const paste = await expectEvent(stream.events, 'paste')
  const { message } = JSON.parse(paste.data) as { message: string }
  expect(message.toLowerCase()).toContain('api key')
  const response = await postJson(app, '/auth/login/paste', { input: key })
  expect(response.status).toBe(204)
  return expectDoneAccount(stream.events, {
    provider,
    type: 'api_key',
    key: keyFingerprint(key),
  })
}

describe('multi-account OAuth login', () => {
  it('adds a distinct account per identity; re-login replaces the same identity in place', async () => {
    await tempStore()
    const identity = { email: 'ada@example.com', rotated: false }
    const calls = mockAccountApi(identity)
    const app = createAgentApp()

    const ada = await loginAnthropic(app, anthropicAccount('ada@example.com'))
    await expectAccounts(app, [ada], {
      provider: 'anthropic',
      account: ada.key,
      model: CHAT_MODEL,
    })

    identity.email = 'grace@example.com'
    const grace = await loginAnthropic(app, anthropicAccount('grace@example.com'))
    // Two accounts: the single-account default no longer resolves.
    await expectAccounts(app, [ada, grace])

    // Any stored account can become the active selection.
    const select = await postJson(app, '/auth/selection', {
      provider: 'anthropic',
      account: ada.key,
      model: CHAT_MODEL,
    })
    expect(select.status).toBe(204)

    // Re-authenticating the same identity replaces its credential in place:
    // still two accounts, and the persisted selection (keyed to the stored
    // row) keeps resolving onto the rotated credential.
    identity.email = 'ada@example.com'
    identity.rotated = true
    const adaAgain = await loginAnthropic(app, anthropicAccount('ada@example.com'))
    expect(adaAgain).toEqual(ada)
    await expectAccounts(app, [ada, grace], {
      provider: 'anthropic',
      account: ada.key,
      model: CHAT_MODEL,
    })

    // The next turn runs on the replaced credential: the provider sees the
    // rotated access token, proving the stored row was updated rather than
    // orphaned.
    const chat = await postJson(app, '/chat', { messages: [{ role: 'user', content: 'Hi' }] })
    expect(chat.status).toBe(200)
    const events = readSse(chat.body as ReadableStream<Uint8Array>)
    await expectDelta(events, 'hello from moko')
    const payload = await expectDoneText(events, 'hello from moko')
    expect(payload).toMatchObject({ provider: 'anthropic', account: ada.key, model: CHAT_MODEL })
    expect(calls.authorizations).toEqual(['Bearer sk-ant-oat-ada@example.com-rotated-access'])
    expect(calls.chatBodies[0]).toMatchObject({ model: CHAT_MODEL })
  })
})

describe('per-account removal', () => {
  it('removing one account leaves siblings functional', async () => {
    await tempStore()
    const identity = { email: 'ada@example.com', rotated: false }
    const calls = mockAccountApi(identity)
    const app = createAgentApp()

    const ada = await loginAnthropic(app, anthropicAccount('ada@example.com'))
    identity.email = 'grace@example.com'
    await loginAnthropic(app, anthropicAccount('grace@example.com'))
    const openai = await loginApiKey(app, 'openai', 'sk-test-openai-key')

    // Removing grace leaves ada (same provider) and the OpenAI API-key
    // account (sibling provider) fully listed.
    const removed = await postJson(app, '/auth/accounts/delete', {
      provider: 'anthropic',
      account: 'email:grace@example.com|org:org-uuid-1',
    })
    expect(removed.status).toBe(204)
    await expectAccounts(app, [ada, openai], {
      provider: 'anthropic',
      account: ada.key,
      model: CHAT_MODEL,
    })

    // Unknown accounts are a 404, not a crash.
    const missing = await postJson(app, '/auth/accounts/delete', {
      provider: 'anthropic',
      account: 'email:nobody@example.com|org:org-uuid-1',
    })
    expect(missing.status).toBe(404)

    // The remaining OAuth account still drives chat.
    const chat = await postJson(app, '/chat', { messages: [{ role: 'user', content: 'Hi' }] })
    expect(chat.status).toBe(200)
    const events = readSse(chat.body as ReadableStream<Uint8Array>)
    await expectDelta(events, 'hello from moko')
    await expectDoneText(events, 'hello from moko')
    expect(calls.authorizations).toEqual(['Bearer sk-ant-oat-ada@example.com-live-access'])
  })

  it('removing the active account re-selects sensibly, down to signed-out', async () => {
    await tempStore()
    const identity = { email: 'ada@example.com', rotated: false }
    mockAccountApi(identity)
    const app = createAgentApp()

    const ada = await loginAnthropic(app, anthropicAccount('ada@example.com'))
    identity.email = 'grace@example.com'
    const grace = await loginAnthropic(app, anthropicAccount('grace@example.com'))
    const select = await postJson(app, '/auth/selection', {
      provider: 'anthropic',
      account: grace.key,
      model: CHAT_MODEL,
    })
    expect(select.status).toBe(204)

    // Deleting the selected account re-homes the selection to a remaining
    // account of the same provider, so chat keeps working.
    await postJson(app, '/auth/accounts/delete', {
      provider: 'anthropic',
      account: grace.key,
    })
    await expectAccounts(app, [ada], {
      provider: 'anthropic',
      account: ada.key,
      model: CHAT_MODEL,
    })

    // Deleting the last account of the provider falls back across providers
    // when one remains.
    const openai = await loginApiKey(app, 'openai', 'sk-test-openai-key')
    await postJson(app, '/auth/accounts/delete', { provider: 'anthropic', account: ada.key })
    const status = await app.request('http://127.0.0.1/auth/status')
    const body = (await status.json()) as {
      accounts: Record<string, unknown>[]
      selection: { provider: string; account: string; model: string } | null
    }
    expect(body.accounts).toEqual([openai])
    expect(body.selection).toMatchObject({ provider: 'openai', account: openai.key })

    // Deleting every account clears the selection: the chat route reports
    // signed-out (401) instead of stranding on a dead selection.
    await postJson(app, '/auth/accounts/delete', {
      provider: 'openai',
      account: openai.key as string,
    })
    await expectAccounts(app, [])
    const chat = await postJson(app, '/chat', { messages: [{ role: 'user', content: 'Hi' }] })
    expect(chat.status).toBe(401)
  })
})

describe('API-key providers', () => {
  it('adds an API-key account through the paste flow without exposing the key', async () => {
    await tempStore()
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        throw new Error(`unexpected fetch: ${requestUrl(input)}`)
      }),
    )
    const app = createAgentApp()

    const account = await loginApiKey(app, 'openai', 'sk-test-openai-key')

    // The picker catalog now includes the provider's models.
    const models = await app.request('http://127.0.0.1/auth/models')
    const catalog = (await models.json()) as {
      providers: { provider: string; models: { id: string; name: string }[] }[]
    }
    const openai = catalog.providers.find((entry) => entry.provider === 'openai')
    expect(openai?.models.map((model) => model.id)).toContain('gpt-4.1')

    // The raw key never appears on any status surface.
    const status = await app.request('http://127.0.0.1/auth/status')
    const statusText = JSON.stringify(await status.json())
    expect(statusText).not.toContain('sk-test-openai-key')
    expect(account).toEqual({
      provider: 'openai',
      type: 'api_key',
      key: keyFingerprint('sk-test-openai-key'),
    })
  })

  it('persists across restarts and keeps the catalog unlocked', async () => {
    await tempStore()
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        throw new Error(`unexpected fetch: ${requestUrl(input)}`)
      }),
    )
    const app = createAgentApp()
    const account = await loginApiKey(app, 'openai', 'sk-test-openai-key')

    // Simulate a sidecar restart: a brand-new app over the same credential
    // store file still lists the account, resolves the single-account
    // default selection (#26), and serves the unlocked catalog.
    const restarted = createAgentApp()
    await expectAccounts(restarted, [account], {
      provider: 'openai',
      account: account.key as string,
      model: 'chat-latest',
    })
    const models = await restarted.request('http://127.0.0.1/auth/models')
    const catalog = (await models.json()) as {
      providers: { provider: string; models: { id: string }[] }[]
    }
    const openaiModels = catalog.providers.find((entry) => entry.provider === 'openai')?.models
    expect(openaiModels?.length).toBeGreaterThan(0)
    expect(openaiModels?.map((model) => model.id)).toContain('chat-latest')
  })

  it('same key replaces in place; a different key adds a distinct account', async () => {
    await tempStore()
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        throw new Error(`unexpected fetch: ${requestUrl(input)}`)
      }),
    )
    const app = createAgentApp()

    const first = await loginApiKey(app, 'groq', 'sk-groq-first')
    const second = await loginApiKey(app, 'groq', 'sk-groq-second')
    await expectAccounts(app, [first, second])

    const again = await loginApiKey(app, 'groq', 'sk-groq-first')
    expect(again).toEqual(first)
    await expectAccounts(app, [first, second])
  })

  it('lists addable providers with their supported auth types', async () => {
    await tempStore()
    const app = createAgentApp()

    const response = await app.request('http://127.0.0.1/auth/providers')
    const body = (await response.json()) as {
      providers: { id: string; name: string; authTypes: string[] }[]
    }
    const byId = new Map(body.providers.map((provider) => [provider.id, provider]))
    expect(byId.get('anthropic')?.authTypes).toEqual(['oauth', 'api_key'])
    expect(byId.get('groq')?.authTypes).toEqual(['api_key'])

    const unknown = await startJsonLoginStream(app, { provider: 'nope', type: 'oauth' })
    expect(unknown.response.status).toBe(404)
    const wrongType = await startJsonLoginStream(app, { provider: 'groq', type: 'oauth' })
    expect(wrongType.response.status).toBe(400)
  })
})
