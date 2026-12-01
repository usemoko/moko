import { createCredentialStore } from '@moko/agent-auth'
import type { AuthCredentialStore } from '@moko/agent-auth'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createAgentServer } from '../src/index'
import type { AgentApp } from '../src/index'
import { createSession } from '../src/session'
import { anthropicAccount, CHAT_MODEL, loginAnthropic } from './accounts/harness'
import { assistantReply, postChat, sseResponse } from './chat/helpers'
import { bootstrapResponse, createTempCredentialStore, postJson, tokenResponse } from './helpers'
import type { TempCredentialStore } from './helpers'

/**
 * Re-login reporting seam (spec #21 / ticket #101): definitive refresh
 * failures persist in the credential store and survive a close/reopen. A
 * successful login clears only that identity; provider logout and logout-all
 * clear through the HTTP surface. Transient refresh errors never persist a
 * prompt. Sibling disabled accounts stay reported after one account
 * re-authenticates. Only the durable `oauth_refresh_failed` cause prompts;
 * legacy free-form `oauth refresh failed:…` text does not.
 */

const TOKEN_URL = 'https://platform.claude.com/v1/oauth/token'
const BOOTSTRAP_URL = 'https://api.anthropic.com/api/claude_cli/bootstrap'
const MESSAGES_URL = 'https://api.anthropic.com/v1/messages'

const RELOGIN_CAUSE = 'oauth_refresh_failed'

// The identity the mocked claude.ai endpoints report; mutated per login.
const identity = { email: 'ada@example.com' }

let temp = undefined as TempCredentialStore | undefined
const stores: AuthCredentialStore[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  await temp?.cleanup(stores.splice(0))
  temp = undefined
})

function rawUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input
  }
  return input instanceof URL ? input.href : input.url
}

function requestUrl(input: RequestInfo | URL): string {
  // The Anthropic SDK appends beta query flags; match on the path only.
  return rawUrl(input).split('?')[0]
}

// Answers the token endpoint: refresh grants are dead (invalid_grant),
// logins exchange codes for the live identity's tokens.
function tokenResponseFor(body: unknown): Response {
  const parsed = JSON.parse(String(body)) as Record<string, unknown>
  if (parsed.grant_type === 'refresh_token') {
    return Response.json(
      { error: 'invalid_grant', error_description: 'Refresh token expired' },
      { status: 400 },
    )
  }
  return tokenResponse(`sk-ant-oat-${identity.email}`, `${identity.email}-refresh`)
}

// Mocks claude.ai: logins exchange codes for the live identity's tokens,
// refresh grants are dead (invalid_grant), chat replies succeed.
function mockClaudeApiWithDeadGrants(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit): Response => {
      const url = requestUrl(input)
      if (url === TOKEN_URL) {
        return tokenResponseFor(init?.body)
      }
      if (url.startsWith(BOOTSTRAP_URL)) {
        return bootstrapResponse(identity.email)
      }
      if (url === MESSAGES_URL) {
        return sseResponse(assistantReply('hello from moko'))
      }
      throw new Error(`unexpected fetch: ${url}`)
    }),
  )
}

// Transient refresh failure (network/5xx): must not soft-disable or prompt.
function mockClaudeApiWithTransientRefreshFailure(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit): Response => {
      const url = requestUrl(input)
      if (url === TOKEN_URL) {
        const parsed = JSON.parse(String(init?.body)) as Record<string, unknown>
        if (parsed.grant_type === 'refresh_token') {
          return new Response('upstream unavailable', { status: 503 })
        }
        return tokenResponse(`sk-ant-oat-${identity.email}`, `${identity.email}-refresh`)
      }
      if (url.startsWith(BOOTSTRAP_URL)) {
        return bootstrapResponse(identity.email)
      }
      if (url === MESSAGES_URL) {
        return sseResponse(assistantReply('hello from moko'))
      }
      throw new Error(`unexpected fetch: ${url}`)
    }),
  )
}

// Past-expiry OAuth account: durable refresh runs immediately.
function expiredAccount(email: string) {
  return {
    type: 'oauth' as const,
    refresh: `${email}-refresh`,
    access: `expired-access-${email}`,
    expires: Date.now() - 1000,
    email,
    orgId: 'org-uuid-1',
    orgName: 'Example Org',
  }
}

// Still valid to the wall clock but inside the 5min durable skew (~2min left):
// forces store refresh rather than relying on an already-dead pi slot token.
function nearExpiryAccount(email: string) {
  return {
    ...expiredAccount(email),
    access: `near-expiry-access-${email}`,
    expires: Date.now() + 2 * 60_000,
  }
}

function openApp(store: AuthCredentialStore): AgentApp {
  return createAgentServer({ session: createSession({ credentialStore: store }) })
}

// Seeds the two expired accounts and serves them through a fresh app.
async function appWithTwoDeadAccounts(): Promise<{
  app: AgentApp
  store: AuthCredentialStore
  path: string
}> {
  temp = await createTempCredentialStore({ suffix: 'moko-relogin-' })
  const store = createCredentialStore(temp.path)
  stores.push(store)
  store.upsertAuthCredential('anthropic', expiredAccount('ada@example.com'))
  store.upsertAuthCredential('anthropic', expiredAccount('grace@example.com'))
  return { app: openApp(store), store, path: temp.path }
}

async function appWithOneDeadAccount(): Promise<{
  app: AgentApp
  store: AuthCredentialStore
  path: string
}> {
  temp = await createTempCredentialStore({ suffix: 'moko-relogin-one-' })
  const store = createCredentialStore(temp.path)
  stores.push(store)
  store.upsertAuthCredential('anthropic', expiredAccount('ada@example.com'))
  return { app: openApp(store), store, path: temp.path }
}

// Reads /auth/status as a typed body.
async function authStatus(app: AgentApp): Promise<{
  accounts: Record<string, unknown>[]
  reLogin: { provider: string; email?: string; orgName?: string; cause: string }[]
}> {
  const status = await app.request('http://127.0.0.1/auth/status')
  return (await status.json()) as {
    accounts: Record<string, unknown>[]
    reLogin: { provider: string; email?: string; orgName?: string; cause: string }[]
  }
}

// Selects the account and runs one chat turn, expecting the 4xx the dead
// refresh surfaces: 409 while other accounts still need a selection, 401
// once the last account is soft-disabled.
async function expectTurnFails(
  app: AgentApp,
  account: Record<string, unknown>,
  status: number,
): Promise<void> {
  const select = await postJson(app, '/auth/selection', {
    provider: 'anthropic',
    account: account.key,
    model: CHAT_MODEL,
  })
  expect(select.status).toBe(204)
  const chat = await postChat(app, 'Hi')
  expect(chat.status).toBe(status)
}

// Both accounts hit the dead refresh through real turns and land in the
// re-login report, soft-disabled. Ada dies first (grace still stands,
// so the turn stops at no-selection); grace's failure empties the
// store (no-account).
async function failBothAccounts(
  app: AgentApp,
): Promise<{ ada: Record<string, unknown>; grace: Record<string, unknown> }> {
  const ada = { ...anthropicAccount('ada@example.com'), groundingEligible: false }
  const grace = { ...anthropicAccount('grace@example.com'), groundingEligible: false }
  await expectTurnFails(app, ada, 409)
  await expectTurnFails(app, grace, 401)
  const status = await authStatus(app)
  expect(status.accounts).toEqual([])
  expect(status.reLogin.map((entry) => entry.email)).toEqual([
    'ada@example.com',
    'grace@example.com',
  ])
  for (const entry of status.reLogin) {
    expect(entry).toMatchObject({
      provider: 'anthropic',
      cause: RELOGIN_CAUSE,
      orgName: 'Example Org',
    })
  }
  return { ada, grace }
}

// …clears only ada's entry: grace's disabled account is still reported.
async function expectOnlyGraceReported(app: AgentApp, ada: Record<string, unknown>): Promise<void> {
  const status = await authStatus(app)
  expect(status.accounts).toEqual([ada])
  expect(status.reLogin).toHaveLength(1)
  expect(status.reLogin[0]).toMatchObject({
    provider: 'anthropic',
    email: 'grace@example.com',
    cause: RELOGIN_CAUSE,
  })
}

describe('re-login reporting after a successful login', () => {
  it('clears only the re-authenticated account; unrelated accounts stay reported', async () => {
    mockClaudeApiWithDeadGrants()
    const { app } = await appWithTwoDeadAccounts()
    const { ada } = await failBothAccounts(app)

    // Re-authenticating ada through the real login flow…
    identity.email = 'ada@example.com'
    const again = await loginAnthropic(app, ada)
    expect(again).toEqual(ada)

    await expectOnlyGraceReported(app, ada)
  })
})

describe('re-login persistence across restart', () => {
  it('reports the prompt after closing and reopening the store', async () => {
    mockClaudeApiWithDeadGrants()
    temp = await createTempCredentialStore({ suffix: 'moko-relogin-restart-' })
    const store = createCredentialStore(temp.path)
    stores.push(store)
    store.upsertAuthCredential('anthropic', nearExpiryAccount('ada@example.com'))
    const app = openApp(store)
    const path = temp.path
    const ada = { ...anthropicAccount('ada@example.com'), groundingEligible: false }
    await expectTurnFails(app, ada, 401)

    const before = await authStatus(app)
    expect(before.accounts).toEqual([])
    expect(before.reLogin).toEqual([
      {
        provider: 'anthropic',
        email: 'ada@example.com',
        orgName: 'Example Org',
        cause: RELOGIN_CAUSE,
      },
    ])

    store.close()
    stores.splice(stores.indexOf(store), 1)
    const reopened = createCredentialStore(path)
    stores.push(reopened)
    const restarted = openApp(reopened)
    const after = await authStatus(restarted)
    expect(after.accounts).toEqual([])
    expect(after.reLogin).toEqual(before.reLogin)
  })
})

describe('re-login cleared through logout HTTP', () => {
  it('clears provider-specific re-login on POST /auth/logout {provider}', async () => {
    mockClaudeApiWithDeadGrants()
    const { app } = await appWithOneDeadAccount()
    const ada = { ...anthropicAccount('ada@example.com'), groundingEligible: false }
    await expectTurnFails(app, ada, 401)
    expect((await authStatus(app)).reLogin).toHaveLength(1)

    const logout = await postJson(app, '/auth/logout', { provider: 'anthropic' })
    expect(logout.status).toBe(204)
    expect((await authStatus(app)).reLogin).toEqual([])
  })

  it('clears every provider re-login on POST /auth/logout null', async () => {
    mockClaudeApiWithDeadGrants()
    const { app } = await appWithTwoDeadAccounts()
    await failBothAccounts(app)
    expect((await authStatus(app)).reLogin).toHaveLength(2)

    const logout = await postJson(app, '/auth/logout', null)
    expect(logout.status).toBe(204)
    expect((await authStatus(app)).reLogin).toEqual([])
  })
})

describe('re-login cause markers', () => {
  it('does not prompt for legacy textual oauth refresh failed causes', async () => {
    temp = await createTempCredentialStore({ suffix: 'moko-relogin-legacy-cause-' })
    const store = createCredentialStore(temp.path)
    stores.push(store)
    const [row] = store.upsertAuthCredential('anthropic', nearExpiryAccount('ada@example.com'))
    expect(row).toBeDefined()
    store.deleteAuthCredential(row?.id ?? -1, 'oauth refresh failed: invalid_grant')
    expect(store.listAuthCredentials()).toEqual([])
    expect(store.listReLoginAccounts()).toEqual([])
  })

  it('prompts for the durable oauth_refresh_failed marker', async () => {
    temp = await createTempCredentialStore({ suffix: 'moko-relogin-durable-cause-' })
    const store = createCredentialStore(temp.path)
    stores.push(store)
    const [row] = store.upsertAuthCredential('anthropic', nearExpiryAccount('ada@example.com'))
    expect(row).toBeDefined()
    store.deleteAuthCredential(row?.id ?? -1, RELOGIN_CAUSE)
    expect(store.listAuthCredentials()).toEqual([])
    expect(store.listReLoginAccounts()).toEqual([
      {
        provider: 'anthropic',
        email: 'ada@example.com',
        orgName: 'Example Org',
        cause: RELOGIN_CAUSE,
      },
    ])
  })
})

describe('transient refresh failures', () => {
  it('does not persist a re-login prompt', async () => {
    mockClaudeApiWithTransientRefreshFailure()
    const { app } = await appWithOneDeadAccount()
    const ada = { ...anthropicAccount('ada@example.com'), groundingEligible: false }
    const select = await postJson(app, '/auth/selection', {
      provider: 'anthropic',
      account: ada.key,
      model: CHAT_MODEL,
    })
    expect(select.status).toBe(204)
    const chat = await postChat(app, 'Hi')
    // Transient failure surfaces as a turn error, not soft-disable.
    expect(chat.status).not.toBe(204)
    const status = await authStatus(app)
    expect(status.reLogin).toEqual([])
    expect(status.accounts).toEqual([ada])
  })
})
