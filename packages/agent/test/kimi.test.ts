import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import type { AuthCredentialStore } from '@moko/agent-auth'
import { createCredentialStore } from '@moko/agent-auth'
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
import { createTempCredentialStore, expectAccounts, postJson } from './helpers'
import type { TempCredentialStore } from './helpers'
import {
  deviceAuthorizationResponse,
  expectKimiFingerprintHeaders,
  KIMI_CLIENT_ID,
  kimiChatReply,
  kimiJwt,
  kimiTokenResponse,
  mockKimiEndpoints,
  pendingTokenResponse,
} from './kimi-helpers'
import { USER_HI, pickerCatalog } from './selection-harness'
import type { SeedOAuthCredential } from './selection-harness'
import {
  expectDelta,
  expectDoneAccount,
  expectDoneText,
  expectError,
  expectEvent,
  expectSseOk,
  startLoginStream,
} from './sse'

/**
 * Kimi provider behavior at the sidecar HTTP seam (spec #21, ticket #28):
 * the RFC 8628 device-code login (user code + verification URI, cancellable
 * poll), the vendored KimiCLI-compatible fingerprint headers on auth and
 * API requests with a persisted device UUID, the auth-filtered picker
 * catalog, refresh + re-login on failed refresh, and provider switching
 * with correct per-turn attribution — all with Kimi's endpoints mocked.
 */

const KIMI = 'kimi-coding'
const KIMI_DEVICE_ID_FILENAME = 'kimi-device-id'

/** An unexpired identity-less Kimi OAuth row payload. */
function kimiAccount(access = 'kimi-access'): SeedOAuthCredential {
  return { type: 'oauth', refresh: 'kimi-refresh', access, expires: Date.now() + 3_600_000 }
}

describe('kimi device-code login', () => {
  const stores: AuthCredentialStore[] = []
  let temp = undefined as TempCredentialStore | undefined

  afterEach(async () => {
    vi.unstubAllGlobals()
    await temp?.cleanup(stores.splice(0))
    temp = undefined
  })

  it('streams the user code and completes when the poll succeeds', async () => {
    temp = await createTempCredentialStore({ suffix: 'moko-kimi-login-' })
    const poll = [pendingTokenResponse(), kimiTokenResponse('kimi-access-1', 'kimi-refresh-1')]
    const calls = mockKimiEndpoints({
      deviceAuthorization: () => deviceAuthorizationResponse(),
      token: () => poll.shift() ?? kimiTokenResponse('kimi-access-1', 'kimi-refresh-1'),
    })
    const app = createAgentApp()

    const { response, events } = await startLoginStream(app, KIMI)
    expectSseOk(response)
    const deviceCode = await expectEvent(events, 'device_code')
    const { userCode, verificationUri } = JSON.parse(deviceCode.data) as {
      userCode: string
      verificationUri: string
    }
    expect(userCode).toBe('WDAB-CDEX')
    expect(verificationUri).toContain('https://auth.kimi.com/device')

    await expectDoneAccount(events, { provider: KIMI, type: 'oauth', key: 'oauth' })
    await expectAccounts(app, [{ provider: KIMI, type: 'oauth', key: 'oauth' }], {
      provider: KIMI,
      account: 'oauth',
      model: 'k3',
    })

    // The vendored fingerprint headers ride on every Kimi auth request,
    // and the device id in the headers is the persisted one.
    expect(calls.deviceAuthorizations).toHaveLength(1)
    expect(calls.tokens.length).toBeGreaterThanOrEqual(2)
    let deviceId = ''
    for (const record of calls.deviceAuthorizations) {
      deviceId = expectKimiFingerprintHeaders(record)
    }
    for (const record of calls.tokens) {
      expectKimiFingerprintHeaders(record)
    }
    const [authorization] = calls.deviceAuthorizations
    expect(authorization?.body.client_id).toBe(KIMI_CLIENT_ID)
    const [firstPoll] = calls.tokens
    expect(firstPoll?.body.grant_type).toBe('urn:ietf:params:oauth:grant-type:device_code')
    const persisted = readFileSync(join(dirname(temp.path), KIMI_DEVICE_ID_FILENAME), 'utf8').trim()
    expect(persisted).toBe(deviceId)
  })

  it('captures the account id from the access token claims', async () => {
    temp = await createTempCredentialStore({ suffix: 'moko-kimi-identity-' })
    const access = kimiJwt({ user_id: 'kimi-user-1', sub: 'kimi-sub-1' })
    mockKimiEndpoints({
      deviceAuthorization: () => deviceAuthorizationResponse(),
      token: () => kimiTokenResponse(access, 'kimi-refresh-1'),
    })
    const app = createAgentApp()

    const { events } = await startLoginStream(app, KIMI)
    await expectEvent(events, 'device_code')
    await expectDoneAccount(events, { provider: KIMI, type: 'oauth', key: 'account:kimi-user-1' })
    await expectAccounts(app, [{ provider: KIMI, type: 'oauth', key: 'account:kimi-user-1' }], {
      provider: KIMI,
      account: 'account:kimi-user-1',
      model: 'k3',
    })
  })

  it('cancelling the login aborts the device poll', async () => {
    temp = await createTempCredentialStore({ suffix: 'moko-kimi-cancel-' })
    const calls = mockKimiEndpoints({
      // A long interval guarantees the cancel lands during the first wait.
      deviceAuthorization: () => deviceAuthorizationResponse({ interval: 30 }),
      token: () => pendingTokenResponse(),
    })
    const app = createAgentApp()

    const { events } = await startLoginStream(app, KIMI)
    await expectEvent(events, 'device_code')
    const cancel = await postJson(app, '/auth/login/cancel', {})
    expect(cancel.status).toBe(204)
    await expectError(events, 'Login cancelled')
    expect(calls.tokens).toHaveLength(0)
  })

  it('rejects an unknown provider before streaming', async () => {
    temp = await createTempCredentialStore({ suffix: 'moko-kimi-unknown-' })
    mockKimiEndpoints()
    const app = createAgentApp()
    const response = await postJson(app, '/auth/login', { provider: 'not-a-provider' })
    expect(response.status).toBe(404)
  })
})

describe('kimi picker catalog', () => {
  const stores: AuthCredentialStore[] = []
  let temp = undefined as TempCredentialStore | undefined

  afterEach(async () => {
    vi.unstubAllGlobals()
    await temp?.cleanup(stores.splice(0))
    temp = undefined
  })

  function appOver(store: AuthCredentialStore): AgentApp {
    return createAgentApp({ session: createSession({ credentialStore: store }) })
  }

  it('lists kimi models only while a kimi account is connected', async () => {
    temp = await createTempCredentialStore({ suffix: 'moko-kimi-catalog-' })
    mockKimiEndpoints()

    // No account → no kimi catalog entry.
    const empty = createCredentialStore(temp.path)
    stores.push(empty)
    expect(await pickerCatalog(appOver(empty))).toEqual([])

    // Connected → the kimi chat models appear.
    const seeded = createCredentialStore(temp.path)
    stores.push(seeded)
    seeded.upsertAuthCredential(KIMI, kimiAccount())
    const catalog = await pickerCatalog(appOver(seeded))
    expect(catalog.map((entry) => entry.provider)).toEqual([KIMI])
    const [entry] = catalog
    expect(entry?.models.map((model) => model.id)).toContain('k3')

    // Signed out → the catalog entry disappears again.
    const logout = await postJson(appOver(seeded), '/auth/logout', { provider: KIMI })
    expect(logout.status).toBe(204)
    expect(await pickerCatalog(appOver(seeded))).toEqual([])
  })
})

describe('kimi chat turns', () => {
  const stores: AuthCredentialStore[] = []
  let temp = undefined as TempCredentialStore | undefined

  afterEach(async () => {
    vi.unstubAllGlobals()
    await temp?.cleanup(stores.splice(0))
    temp = undefined
  })

  function appWithKimiAccount(credential: SeedOAuthCredential): {
    app: AgentApp
    store: AuthCredentialStore
  } {
    const store = createCredentialStore(temp?.path ?? '')
    stores.push(store)
    store.upsertAuthCredential(KIMI, credential)
    return { app: createAgentApp({ session: createSession({ credentialStore: store }) }), store }
  }

  it('sends fingerprint and bearer headers on chat requests and attributes the turn', async () => {
    temp = await createTempCredentialStore({ suffix: 'moko-kimi-chat-' })
    const calls = mockKimiEndpoints({ chat: () => sseResponse(kimiChatReply('Hello from Kimi')) })
    const { app } = appWithKimiAccount(kimiAccount())

    const { events } = await startChatStream(app, USER_HI)
    await expectDelta(events, 'Hello from Kimi')
    const done = await expectDoneText(events, 'Hello from Kimi')
    expect(done).toMatchObject({ provider: KIMI, account: 'oauth', model: 'k3' })

    expect(calls.chats).toHaveLength(1)
    for (const record of calls.chats) {
      expectKimiFingerprintHeaders(record)
      expect(record.headers.authorization).toBe('Bearer kimi-access')
    }
  })

  it('refreshes an expired token before the provider call and persists the rotation', async () => {
    temp = await createTempCredentialStore({ suffix: 'moko-kimi-refresh-' })
    const calls = mockKimiEndpoints({
      token: () => kimiTokenResponse('kimi-new-access', 'kimi-new-refresh'),
      chat: () => sseResponse(kimiChatReply('refreshed')),
    })
    const { app, store } = appWithKimiAccount({
      type: 'oauth',
      refresh: 'kimi-old-refresh',
      access: 'kimi-old-access',
      expires: Date.now() - 1000,
    })

    const { events } = await startChatStream(app, USER_HI)
    await expectDelta(events, 'refreshed')
    await expectDoneText(events, 'refreshed')

    expect(calls.tokens).toHaveLength(1)
    for (const record of calls.tokens) {
      expectKimiFingerprintHeaders(record)
      expect(record.body.grant_type).toBe('refresh_token')
      expect(record.body.refresh_token).toBe('kimi-old-refresh')
    }
    for (const record of calls.chats) {
      expect(record.headers.authorization).toBe('Bearer kimi-new-access')
    }
    const [row] = store.listAuthCredentials(KIMI)
    if (row?.credential.type !== 'oauth') {
      throw new Error('expected a stored kimi oauth row')
    }
    expect(row.credential.access).toBe('kimi-new-access')
    expect(row.credential.refresh).toBe('kimi-new-refresh')
  })

  it('soft-disables the account and reports re-login when the refresh fails definitively', async () => {
    temp = await createTempCredentialStore({ suffix: 'moko-kimi-relogin-' })
    mockKimiEndpoints({
      token: () =>
        Response.json(
          { error: 'invalid_grant', error_description: 'Refresh token expired' },
          { status: 400 },
        ),
    })
    const { app } = appWithKimiAccount({
      type: 'oauth',
      refresh: 'kimi-dead-refresh',
      access: 'kimi-dead-access',
      expires: Date.now() - 1000,
    })

    const turn = await postJson(app, '/chat', { messages: USER_HI })
    expect(turn.status).toBe(401)

    const status = await app.request('http://127.0.0.1/auth/status')
    const body = (await status.json()) as {
      accounts: unknown[]
      reLogin: { provider: string; cause: string }[]
      selection: unknown
    }
    expect(body.accounts).toEqual([])
    expect(body.selection).toBeNull()
    expect(body.reLogin).toHaveLength(1)
    const [entry] = body.reLogin
    expect(entry?.provider).toBe(KIMI)
    expect(entry?.cause).toContain('Refresh token expired')
  })

  it('keeps the device id stable across sidecar restarts', async () => {
    temp = await createTempCredentialStore({ suffix: 'moko-kimi-restart-' })
    const calls = mockKimiEndpoints({ chat: () => sseResponse(kimiChatReply('hi')) })
    const seeded = createCredentialStore(temp.path)
    stores.push(seeded)
    seeded.upsertAuthCredential(KIMI, kimiAccount())

    const first = createCredentialStore(temp.path)
    stores.push(first)
    const firstEvents = (await startChatStream(appWith(first), USER_HI)).events
    await expectDelta(firstEvents, 'hi')
    await expectDoneText(firstEvents, 'hi')
    first.close()
    stores.pop()

    const reopened = createCredentialStore(temp.path)
    stores.push(reopened)
    const reopenedEvents = (await startChatStream(appWith(reopened), USER_HI)).events
    await expectDelta(reopenedEvents, 'hi')
    await expectDoneText(reopenedEvents, 'hi')

    expect(calls.chats).toHaveLength(2)
    const deviceIds = calls.chats.map((record) => record.headers['x-msh-device-id'])
    expect(new Set(deviceIds).size).toBe(1)
  })

  function appWith(store: AuthCredentialStore): AgentApp {
    return createAgentApp({ session: createSession({ credentialStore: store }) })
  }
})

describe('switching between kimi and other providers', () => {
  const stores: AuthCredentialStore[] = []
  let temp = undefined as TempCredentialStore | undefined

  afterEach(async () => {
    vi.unstubAllGlobals()
    await temp?.cleanup(stores.splice(0))
    temp = undefined
  })

  it('attributes consecutive claude and kimi turns to their selections', async () => {
    temp = await createTempCredentialStore({ suffix: 'moko-kimi-switch-' })
    const anthropic = new AnthropicMock({
      messages: () => sseResponse(assistantReply('Claude here')),
    })
    const calls = mockKimiEndpoints({
      chat: () => sseResponse(kimiChatReply('Kimi here')),
      other: (input, init) => anthropic.handle(input, init),
    })
    const store = createCredentialStore(temp.path)
    stores.push(store)
    store.upsertAuthCredential('anthropic', { ...CHAT_CREDENTIAL })
    store.upsertAuthCredential(KIMI, kimiAccount())
    const app = createAgentApp({ session: createSession({ credentialStore: store }) })

    // Turn one on the Claude selection.
    const claudeSelect = await postJson(app, '/auth/selection', {
      provider: 'anthropic',
      account: 'oauth',
      model: 'claude-sonnet-5-5',
    })
    expect(claudeSelect.status).toBe(204)
    const first = await startChatStream(app, USER_HI)
    await expectDelta(first.events, 'Claude here')
    const firstDone = await expectDoneText(first.events, 'Claude here')
    expect(firstDone).toMatchObject({ provider: 'anthropic', model: 'claude-sonnet-5-5' })
    expect(anthropic.messages).toHaveLength(1)
    expect(calls.chats).toHaveLength(0)

    // Turn two on the Kimi selection, history carrying turn one's attribution.
    const kimiSelect = await postJson(app, '/auth/selection', {
      provider: KIMI,
      account: 'oauth',
      model: 'k3',
    })
    expect(kimiSelect.status).toBe(204)
    const second = await startChatStream(app, [
      ...USER_HI,
      {
        role: 'assistant',
        content: 'Claude here',
        provider: 'anthropic',
        model: 'claude-sonnet-5-5',
      },
      { role: 'user', content: 'switch to kimi' },
    ])
    await expectDelta(second.events, 'Kimi here')
    const secondDone = await expectDoneText(second.events, 'Kimi here')
    expect(secondDone).toMatchObject({ provider: KIMI, account: 'oauth', model: 'k3' })
    expect(anthropic.messages).toHaveLength(1)
    expect(calls.chats).toHaveLength(1)
    for (const record of calls.chats) {
      expectKimiFingerprintHeaders(record)
      expect(record.headers.authorization).toBe('Bearer kimi-access')
    }
  })
})
