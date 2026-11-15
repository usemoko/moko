import { createCredentialStore } from '@moko/agent-auth'
import type { AuthCredentialStore } from '@moko/agent-auth'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createAgentServer } from '../src/index'
import type { AgentApp } from '../src/index'
import { createSession } from '../src/session'
import { anthropicAccount, loginAnthropic } from './accounts/harness'
import { assistantReply, sseResponse } from './chat/helpers'
import { bootstrapResponse, createTempCredentialStore, postJson, tokenResponse } from './helpers'
import type { TempCredentialStore } from './helpers'

/**
 * Re-login reporting seam (spec #21 review): a successful login clears only
 * the re-login entries of the account it re-authenticated. A login for one
 * identity must leave unrelated disabled accounts reported through
 * /auth/status. Driven at the sidecar HTTP seam: two accounts seeded with
 * expired tokens fail their refreshes (invalid_grant) through real chat
 * turns, then one account re-authenticates through pi's real login flow
 * with claude.ai mocked at globalThis.fetch.
 */

const TOKEN_URL = 'https://platform.claude.com/v1/oauth/token'
const BOOTSTRAP_URL = 'https://api.anthropic.com/api/claude_cli/bootstrap'
const MESSAGES_URL = 'https://api.anthropic.com/v1/messages'

const USER_HI = [{ role: 'user', content: 'Hi' }]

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

// One expired OAuth account whose next provider call must try to refresh.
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

// Seeds the two expired accounts and serves them through a fresh app.
async function appWithTwoDeadAccounts(): Promise<{ app: AgentApp }> {
  temp = await createTempCredentialStore({ suffix: 'moko-relogin-' })
  const store = createCredentialStore(temp.path)
  stores.push(store)
  store.upsertAuthCredential('anthropic', expiredAccount('ada@example.com'))
  store.upsertAuthCredential('anthropic', expiredAccount('grace@example.com'))
  return { app: createAgentServer({ session: createSession({ credentialStore: store }) }) }
}

// Reads /auth/status as a typed body.
async function authStatus(app: AgentApp): Promise<{
  accounts: Record<string, unknown>[]
  reLogin: { provider: string; email?: string; cause: string }[]
}> {
  const status = await app.request('http://127.0.0.1/auth/status')
  return (await status.json()) as {
    accounts: Record<string, unknown>[]
    reLogin: { provider: string; email?: string; cause: string }[]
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
    model: 'claude-fable-5',
  })
  expect(select.status).toBe(204)
  const chat = await postJson(app, '/chat', { messages: USER_HI })
  expect(chat.status).toBe(status)
}

// Both accounts hit the dead refresh through real turns and land in the
// re-login report, soft-disabled. Ada dies first (grace still stands,
// so the turn stops at no-selection); grace's failure empties the
// store (no-account).
async function failBothAccounts(
  app: AgentApp,
): Promise<{ ada: Record<string, unknown>; grace: Record<string, unknown> }> {
  const ada = anthropicAccount('ada@example.com')
  const grace = anthropicAccount('grace@example.com')
  await expectTurnFails(app, ada, 409)
  await expectTurnFails(app, grace, 401)
  const status = await authStatus(app)
  expect(status.accounts).toEqual([])
  expect(status.reLogin.map((entry) => entry.email)).toEqual([
    'ada@example.com',
    'grace@example.com',
  ])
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
  })
  expect(status.reLogin[0]?.cause).toContain('invalid_grant')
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
