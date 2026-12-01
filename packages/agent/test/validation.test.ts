/**
 * Invalid-input boundary tests (spec #22, ticket #31): malformed JSON,
 * malformed or missing fields on every route that accepts input. Error
 * responses must carry a useful `{error}` string, malformed input must never
 * trigger side effects (notably a malformed `/auth/logout` must not sign out
 * seeded accounts nor cancel a pending login), and absent vs null bodies keep
 * their day-one default meanings.
 */

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { createAgentServer } from '../src/index'
import type { AgentApp } from '../src/index'
import {
  cleanupAccountsTempStore,
  freshTempStore,
  loginApiKey,
  stubFetchToFail,
} from './accounts/harness'
import {
  appWithMockedLogin,
  appWithUnsettledLogin,
  loginToDone,
  mockUnsettledTokenExchange,
} from './auth/harness'
import { expectAccounts, postJson } from './helpers'
import { expectEvent, expectSelect, readSse, startLoginStream } from './sse'
import type { SseEvent } from './sse'

afterEach(cleanupAccountsTempStore)

// A fresh temp store plus an app with remote calls stubbed to fail.
async function isolatedApp(): Promise<AgentApp> {
  await freshTempStore()
  stubFetchToFail()
  return createAgentServer()
}

// POSTs a raw, not-necessarily-parseable body as application/json.
function postRaw(app: AgentApp, path: string, body: string): Promise<Response> {
  return app.request(`http://127.0.0.1${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  })
}

// Asserts the 400 contract without pinning the exact validation wording.
async function expectBadRequest(response: Response): Promise<void> {
  expect(response.status).toBe(400)
  const body: unknown = await response.json()
  if (typeof body !== 'object' || body === null || !('error' in body)) {
    throw new Error(`expected an {error} body, got ${JSON.stringify(body)}`)
  }
  const { error } = body
  expect(typeof error).toBe('string')
  if (typeof error === 'string') {
    expect(error.trim().length).toBeGreaterThan(0)
  }
}

// Captures the full /auth/status payload (accounts, re-login state, active
// selection) through the HTTP seam for before/after comparisons.
async function captureStatus(app: AgentApp): Promise<unknown> {
  const response = await app.request('http://127.0.0.1/auth/status')
  return response.json()
}

// Terminal login cancellation: an `error` SSE event with a non-empty
// message, then the stream closes. The exact wording is incidental
// ('Login cancelled' today), so only the terminal shape is pinned.
async function expectTerminalCancel(events: AsyncGenerator<SseEvent>): Promise<void> {
  const error = await expectEvent(events, 'error')
  const { message } = JSON.parse(error.data) as { message: string }
  expect(typeof message).toBe('string')
  if (typeof message === 'string') {
    expect(message.trim().length).toBeGreaterThan(0)
  }
  await expect(events.next()).resolves.toMatchObject({ done: true })
}

describe('malformed JSON bodies', () => {
  it.each([
    '/chat',
    '/auth/login',
    '/auth/login/paste',
    '/auth/login/select',
    '/auth/accounts/delete',
    '/auth/logout',
    '/auth/selection',
    '/auth/login/cancel',
  ])('rejects unparseable JSON on %s with 400', async (path) => {
    const app = await isolatedApp()

    await expectBadRequest(await postRaw(app, path, '{unclosed'))
  })
})

describe('POST /auth/logout side effects', () => {
  it('rejects malformed JSON with 400 without signing out the account or cancelling the pending login', async () => {
    const { app } = await appWithMockedLogin()
    await loginToDone(app)

    // A second login stays in flight (token exchange never settles).
    mockUnsettledTokenExchange()
    const pending = await startLoginStream(app)
    expect(pending.response.status).toBe(200)
    await expectSelect(pending.events, [
      { id: 'browser', label: 'Browser login (default)' },
      { id: 'copy_code', label: 'Copy code login (headless)' },
    ])

    const before = await captureStatus(app)
    const rejected = await postRaw(app, '/auth/logout', '{unclosed')
    await expectBadRequest(rejected)

    // Neither side effect happened: accounts, re-login state, and the
    // active selection are unchanged, and the pending login still accepts
    // its select answer.
    expect(await captureStatus(app)).toEqual(before)
    const answer = await postJson(app, '/auth/login/select', { option: 'browser' })
    expect(answer.status).toBe(204)
    await expectEvent(pending.events, 'auth_url')
    await expectEvent(pending.events, 'paste')
    await app.request('http://127.0.0.1/auth/login/cancel', { method: 'POST' })
    await expectTerminalCancel(pending.events)
  })

  it('signs out every provider for a null body but rejects non-string providers', async () => {
    const app = await isolatedApp()
    const account = await loginApiKey(app, 'openai', 'sk-test-openai-key')

    const logout = await postRaw(app, '/auth/logout', 'null')
    expect(logout.status).toBe(204)
    await expectAccounts(app, [])

    const again = await loginApiKey(app, 'openai', 'sk-test-openai-key')
    expect(again).toEqual(account)

    const before = await captureStatus(app)
    await expectBadRequest(await postJson(app, '/auth/logout', { provider: 42 }))
    expect(await captureStatus(app)).toEqual(before)
  })
})

describe('POST /chat request shape', () => {
  const chatId = '00000000-0000-4000-8000-000000000001'

  it.each([
    ['an empty object', '{}'],
    ['missing text', `{"chatId":"${chatId}"}`],
    ['blank text', `{"chatId":"${chatId}","text":"   "}`],
    ['missing chatId', '{"text":"hi"}'],
    ['a non-uuid chatId', '{"chatId":"not-a-uuid","text":"hi"}'],
    ['legacy caller-owned messages', '{"messages":[{"role":"user","content":"hi"}]}'],
    [
      'legacy messages with attribution',
      '{"messages":[{"role":"assistant","content":"x","provider":"anthropic","model":"claude-fable-5"}]}',
    ],
  ])('rejects %s with 400', async (_label, body) => {
    const app = await isolatedApp()

    await expectBadRequest(await postRaw(app, '/chat', body))
  })
})

describe('POST /auth/login request shape', () => {
  it('rejects a non-object body and bad field types with 400', async () => {
    const app = await isolatedApp()

    await expectBadRequest(await postRaw(app, '/auth/login', '42'))
    await expectBadRequest(await postJson(app, '/auth/login', { provider: 42 }))
    await expectBadRequest(
      await postJson(app, '/auth/login', { provider: 'anthropic', type: 'other' }),
    )
  })

  it('starts the default anthropic flow for a null body', async () => {
    const app = await isolatedApp()

    const response = await postRaw(app, '/auth/login', 'null')
    expect(response.status).toBe(200)
    if (!response.body) throw new Error('expected a login event stream')
    const events = readSse(response.body)
    await expectEvent(events, 'select')
    await app.request('http://127.0.0.1/auth/login/cancel', { method: 'POST' })
    await expectTerminalCancel(events)
  })
})

describe('POST /auth/login answers', () => {
  it('accepts an absent body on cancel with 204', async () => {
    const app = await isolatedApp()

    const response = await app.request('http://127.0.0.1/auth/login/cancel', { method: 'POST' })
    expect(response.status).toBe(204)
  })

  it('rejects blank answers with 400 and valid answers without a pending flow with 409', async () => {
    const app = await isolatedApp()

    await expectBadRequest(await postJson(app, '/auth/login/paste', { input: '   ' }))
    await expectBadRequest(await postJson(app, '/auth/login/select', { option: '' }))

    const paste = await postJson(app, '/auth/login/paste', { input: 'sk-ant-...' })
    expect(paste.status).toBe(409)
    const select = await postJson(app, '/auth/login/select', { option: 'browser' })
    expect(select.status).toBe(409)
  })

  it('keeps a pending flow alive after rejecting a malformed answer body', async () => {
    const { app, stream } = await appWithUnsettledLogin()

    await expectSelect(stream.events, [
      { id: 'browser', label: 'Browser login (default)' },
      { id: 'copy_code', label: 'Copy code login (headless)' },
    ])

    // The pending select still accepts a valid answer.
    const answer = await postJson(app, '/auth/login/select', { option: 'browser' })
    expect(answer.status).toBe(204)
    await expectEvent(stream.events, 'auth_url')
    await expectEvent(stream.events, 'paste')
    await app.request('http://127.0.0.1/auth/login/cancel', { method: 'POST' })
    await expectTerminalCancel(stream.events)
  })
})

describe('POST /auth/accounts/delete and /auth/selection request shape', () => {
  it('rejects non-string fields with 400 without touching accounts', async () => {
    const app = await isolatedApp()
    const account = await loginApiKey(app, 'openai', 'sk-test-openai-key')

    const before = await captureStatus(app)
    await expectBadRequest(
      await postJson(app, '/auth/accounts/delete', { provider: 'openai', account: 7 }),
    )
    await expectBadRequest(
      await postJson(app, '/auth/selection', {
        provider: 'openai',
        account: account.key,
        model: 7,
      }),
    )

    // Nothing was deleted and no selection was set.
    expect(await captureStatus(app)).toEqual(before)
  })
})
