import { createCredentialStore } from '@moko/agent-auth'
import type { AuthCredentialStore, OAuthCredential } from '@moko/agent-auth'
import { afterEach, expect, vi } from 'vite-plus/test'

import { createAgentServer } from '../../src/index'
import type { AgentApp } from '../../src/index'
import { createSession } from '../../src/session'
import { startChatStream } from '../chat/helpers'
import type { AnthropicMock } from '../chat/helpers'
import { createTempCredentialStore, postJson } from '../helpers'
import type { TempCredentialStore } from '../helpers'
import { codexAccessToken, mockOpenAiCodexApi } from '../openai-codex/helpers'
import type { OpenAiCodexCalls, OpenAiCodexMock } from '../openai-codex/helpers'
import { expectDelta, expectDoneText } from '../sse'

/**
 * Fixtures and chat-scenario drivers for the OpenAI Codex seam tests:
 * temp-store app boot, the stored-credential shapes, the token-refresh and
 * re-login turns, and the Claude ↔ Codex switching turn. Split out of the
 * suites so each test body stays within the lint complexity budgets without
 * losing any assertion; the login-flow drivers live in
 * codex-login-harness.ts.
 */

const CODEX_ACCOUNT = {
  provider: 'openai-codex',
  type: 'oauth',
  key: 'email:ada@example.com|org:chatgpt-acc-1',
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

const USER_HI = 'Hi'

let temp = undefined as TempCredentialStore | undefined
const stores: AuthCredentialStore[] = []

function installCodexStoreCleanup(): void {
  afterEach(async () => {
    vi.unstubAllGlobals()
    await temp?.cleanup(stores.splice(0))
    temp = undefined
  })
}

async function appWithMockedCodex(
  options: Parameters<typeof mockOpenAiCodexApi>[0] = {},
): Promise<{ app: AgentApp; calls: OpenAiCodexCalls }> {
  temp = await createTempCredentialStore()
  const calls = mockOpenAiCodexApi(options)
  return { app: createAgentServer(), calls }
}

async function appWithStoredAccounts(
  credentials: { provider: string; credential: OAuthCredential }[],
): Promise<{ app: AgentApp; store: AuthCredentialStore }> {
  temp = await createTempCredentialStore()
  const store = createCredentialStore(temp.path)
  stores.push(store)
  for (const { provider, credential } of credentials) {
    store.upsertAuthCredential(provider, credential)
  }
  return { app: createAgentServer({ session: createSession({ credentialStore: store }) }), store }
}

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

async function appWithExpiredCodexAccount(): Promise<{ app: AgentApp }> {
  const { app } = await appWithStoredAccounts([
    {
      provider: 'openai-codex',
      credential: storedCodexCredential({ expires: Date.now() - 1000 }),
    },
  ])
  return { app }
}

function expectCodexRefreshRotation(calls: OpenAiCodexCalls, rotatedToken: string): void {
  expect(calls.tokens[0]).toMatchObject({
    grant_type: 'refresh_token',
    refresh_token: 'codex-refresh',
  })
  expect(calls.responses[0]?.authorization).toBe(`Bearer ${rotatedToken}`)
  expect(calls.responses[0]?.body.model).toBe('gpt-5.6-luna')
}

async function expectCodexReloginState(app: AgentApp): Promise<void> {
  const status = await app.request('http://127.0.0.1/auth/status')
  const body = (await status.json()) as {
    accounts: unknown[]
    reLogin: { provider: string; email?: string; cause: string }[]
  }
  expect(body.accounts).toEqual([])
  expect(body.reLogin).toHaveLength(1)
  expect(body.reLogin[0]?.provider).toBe('openai-codex')
  expect(body.reLogin[0]?.email).toBe('ada@example.com')
  expect(body.reLogin[0]?.cause).toBe('oauth_refresh_failed')
}

// Stubs fetch so Codex URLs go to the Codex mock and everything else goes to
// the Anthropic mock (the two mocks cover disjoint endpoint sets).
function stubDualProviderFetch(anthropic: AnthropicMock, codex: OpenAiCodexMock): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = providerRequestUrl(input)
      if (url.startsWith('https://chatgpt.com/') || url.startsWith('https://auth.openai.com/')) {
        return codex.handle(input, init)
      }
      return anthropic.handle(input, init)
    }),
  )
}

function providerRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input
  }
  return input instanceof URL ? input.href : input.url
}

interface ChatTurn {
  selection: { provider: string; account: string; model: string }
  text: string
  reply: string
  chatId?: string
}

async function runTurnOn(
  app: AgentApp,
  turn: ChatTurn,
): Promise<Record<string, unknown> & { chatId: string }> {
  const response = await postJson(app, '/auth/selection', turn.selection)
  expect(response.status).toBe(204)
  const chat = await startChatStream(app, turn.text, turn.chatId)
  await expectDelta(chat.events, turn.reply)
  const done = await expectDoneText(chat.events, turn.reply)
  return { ...done, chatId: chat.chatId }
}

function expectSwitchedProviderCalls(anthropic: AnthropicMock, codex: OpenAiCodexMock): void {
  expect(anthropic.messages[0]?.body.model).toBe('claude-fable-5')
  expect(codex.responses[0]?.body.model).toBe('gpt-5.6-sol')
  const sent = (codex.responses[0]?.body.input ?? []) as { role: string }[]
  expect(
    sent.filter((message) => message.role !== 'developer').map((message) => message.role),
  ).toEqual(['user', 'assistant', 'user'])
  expect(codex.responses[0]?.body.instructions).toEqual(expect.stringContaining('You are Moko'))
  expect(JSON.stringify(sent)).toContain('Claude here')
}

export {
  appWithExpiredCodexAccount,
  appWithMockedCodex,
  appWithStoredAccounts,
  CODEX_ACCOUNT,
  CODEX_DEFAULT_SELECTION,
  expectCodexRefreshRotation,
  expectCodexReloginState,
  expectSwitchedProviderCalls,
  installCodexStoreCleanup,
  runTurnOn,
  storedCodexCredential,
  stubDualProviderFetch,
  USER_HI,
}
