import { createCredentialStore } from '@moko/agent-auth'
import { describe, expect, it } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import { createAgentServer, createSession } from '../src/index'
import {
  appWithMockedLogin,
  appWithUnsettledLogin,
  completeLoopbackRedirect,
  DEFAULT_SELECTION,
  loginToDone,
  LOGGED_IN_ACCOUNT,
  mockUnsettledTokenExchange,
  tempStore,
} from './auth/harness'
import {
  answerLoginSelect,
  completePasteLogin,
  createTempCredentialStore,
  CREDENTIAL_STORE_PATH_ENV,
  expectAccounts,
  mockAnthropicEndpoints,
  postJson,
} from './helpers'
import {
  expectDoneAccount,
  expectError,
  expectEvent,
  expectPastePrompt,
  expectProgress,
  expectSelect,
  expectSseOk,
  readSse,
  startLoginStream,
} from './sse'

const ANTHROPIC_OAUTH_ACCOUNT = { ...LOGGED_IN_ACCOUNT, groundingEligible: false }
async function emitsDoneAccountOnCompletion(): Promise<void> {
  const { app, calls } = await appWithMockedLogin()
  const { stream, account } = await loginToDone(app)
  expectSseOk(stream.response)
  expect(account).toEqual(ANTHROPIC_OAUTH_ACCOUNT)
  expect(calls.bootstraps).toEqual(['Bearer live-access'])
  await expectAccounts(app, [account], DEFAULT_SELECTION)
}

async function emitsErrorOnTokenExchangeFailure(): Promise<void> {
  await tempStore()
  mockAnthropicEndpoints({
    token: () =>
      new Response('internal error', { status: 500, headers: { 'content-type': 'text/plain' } }),
  })
  const app = createAgentServer()
  const stream = await startLoginStream(app)
  await completePasteLogin(app, stream.events, 'pasted-authorization-code')
  await expectEvent(stream.events, 'progress')
  await expectError(stream.events, 'Token exchange')
}

async function rejectsSecondConcurrentLogin(): Promise<void> {
  const { app, stream } = await appWithUnsettledLogin()
  expect(stream.response.status).toBe(200)

  const second = await app.request('http://127.0.0.1/auth/login', { method: 'POST' })
  expect(second.status).toBe(409)

  await answerLoginSelect(app, stream.events, 'browser')
  await expectPastePrompt(stream.events)
  const pasteResponse = await postJson(app, '/auth/login/paste', { input: 'code' })
  expect(pasteResponse.status).toBe(204)
}

async function overlappingLoginsClaimTheRegistryOnce(): Promise<void> {
  await tempStore()
  mockUnsettledTokenExchange()
  const session = createSession()
  const listProviders = session.listProviders
  const { promise: firstEntered, resolve: markFirstEntered } = Promise.withResolvers<void>()
  const { promise: bothEntered, resolve: markBothEntered } = Promise.withResolvers<void>()
  const { promise: secondMayProceed, resolve: releaseSecond } = Promise.withResolvers<void>()
  let calls = 0
  session.listProviders = async () => {
    calls += 1
    if (calls === 1) {
      markFirstEntered()
      await bothEntered
      return listProviders()
    }
    markBothEntered()
    await secondMayProceed
    return listProviders()
  }
  const app = createAgentServer({ session })

  const firstPromise = app.request('http://127.0.0.1/auth/login', { method: 'POST' })
  await firstEntered
  const secondPromise = app.request('http://127.0.0.1/auth/login', { method: 'POST' })

  const winner = await firstPromise
  expectSseOk(winner)
  releaseSecond()
  const loser = await secondPromise
  expect(loser.status).toBe(409)

  const events = readSse(winner.body as ReadableStream<Uint8Array>)
  await answerLoginSelect(app, events, 'browser')
  await expectPastePrompt(events)
  const cancel = await app.request('http://127.0.0.1/auth/login/cancel', { method: 'POST' })
  expect(cancel.status).toBe(204)
  await expectError(events, 'cancelled')
}

async function loginOnceReleased(app: AgentApp, retries: number): Promise<Response> {
  const response = await app.request('http://127.0.0.1/auth/login', { method: 'POST' })
  if (response.status !== 409 || retries === 0) return response
  await new Promise((resolve) => setTimeout(resolve, 10))
  return loginOnceReleased(app, retries - 1)
}

async function releasesTheLoginWhenTheClientDisconnects(): Promise<void> {
  await tempStore()
  mockUnsettledTokenExchange()
  const app = createAgentServer()
  const first = await app.request('http://127.0.0.1/auth/login', { method: 'POST' })
  expectSseOk(first)
  await first.body?.cancel()

  const next = await loginOnceReleased(app, 20)
  expectSseOk(next)
  await next.body?.cancel()
}

async function cancelsMidFlow(): Promise<void> {
  const { app, stream } = await appWithUnsettledLogin()
  await answerLoginSelect(app, stream.events, 'browser')
  await expectPastePrompt(stream.events)

  const cancel = await app.request('http://127.0.0.1/auth/login/cancel', { method: 'POST' })
  expect(cancel.status).toBe(204)
  await expectError(stream.events, 'cancelled')
}

describe('POST /auth/login', () => {
  it(
    'emits auth_url, then a done account event when the flow completes',
    emitsDoneAccountOnCompletion,
  )
  it('emits an error event when the token exchange fails', emitsErrorOnTokenExchangeFailure)
  it(
    'rejects a second concurrent login; paste feeds the pending prompt',
    rejectsSecondConcurrentLogin,
  )
  it(
    'lets exactly one of two overlapping logins claim the registry; the winner stays reachable',
    overlappingLoginsClaimTheRegistryOnce,
  )
  it('can be cancelled mid-flow', cancelsMidFlow)
  it('releases the login when the client disconnects', releasesTheLoginWhenTheClientDisconnects)
  it('forwards the login-method select with the browser/copy-code options', async () => {
    const { app, stream } = await appWithUnsettledLogin()
    const select = await expectSelect(stream.events, [
      { id: 'browser', label: 'Browser login (default)' },
      { id: 'copy_code', label: 'Copy code login (headless)' },
    ])
    const { message } = JSON.parse(select.data) as { message: string }
    expect(message).toContain('Anthropic')
    await app.request('http://127.0.0.1/auth/login/cancel', { method: 'POST' })
    await expectError(stream.events, 'cancelled')
  })
  it('rejects a login without a provider or with an unknown provider', async () => {
    await tempStore()
    const app = createAgentServer()

    const missing = await app.request('http://127.0.0.1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    expect(missing.status).toBe(400)

    const unknown = await startLoginStream(app, 'not-a-provider')
    expect(unknown.response.status).toBe(404)
  })
})

describe('POST /auth/login loopback redirect', () => {
  it('completes via the browser redirect, with the account on done', async () => {
    const { app, calls } = await appWithMockedLogin('loopback-access', 'loopback-refresh')
    const stream = await startLoginStream(app)

    await answerLoginSelect(app, stream.events, 'browser')

    await completeLoopbackRedirect(stream.events, 'loopback-authorization-code')

    // pi races the manual-code prompt in alongside the loopback wait; it is
    // cancelled once the callback wins.
    await expectEvent(stream.events, 'paste')
    await expectProgress(stream.events, 'Exchanging')
    await expectDoneAccount(stream.events, ANTHROPIC_OAUTH_ACCOUNT)
    expect(calls.tokens[0]).toMatchObject({
      grant_type: 'authorization_code',
      code: 'loopback-authorization-code',
    })
    await expectAccounts(app, [ANTHROPIC_OAUTH_ACCOUNT], DEFAULT_SELECTION)
  })
})

describe('credential store persistence', () => {
  it('reports logged-out initially, then survives a sidecar restart', async () => {
    const { app } = await appWithMockedLogin()
    await expectAccounts(app, [])

    const { account } = await loginToDone(app)

    const restarted = createAgentServer()
    await expectAccounts(restarted, [account], DEFAULT_SELECTION)
  })
})

describe('logout', () => {
  it('drops the provider accounts so status reports logged-out', async () => {
    const { app } = await appWithMockedLogin()
    await loginToDone(app)

    const logout = await postJson(app, '/auth/logout', { provider: 'anthropic' })
    expect(logout.status).toBe(204)

    await expectAccounts(app, [])
  })
})

describe('environment override', () => {
  it('honors MOKO_CREDENTIAL_STORE_PATH for the database location', async () => {
    const { path, cleanup } = await createTempCredentialStore({ suffix: 'moko-env-override-' })
    try {
      expect(process.env[CREDENTIAL_STORE_PATH_ENV]).toBe(path)
      const store = createCredentialStore()
      const [row] = store.upsertAuthCredential('anthropic', {
        type: 'oauth',
        refresh: 'r',
        access: 'a',
        expires: Date.now() + 60_000,
      })
      store.close()
      expect(row?.provider).toBe('anthropic')

      const app = createAgentServer()
      await expectAccounts(
        app,
        [{ provider: 'anthropic', type: 'oauth', key: 'oauth', groundingEligible: false }],
        {
          provider: 'anthropic',
          account: 'oauth',
          model: 'claude-fable-5',
        },
      )
    } finally {
      await cleanup()
    }
  })
})
