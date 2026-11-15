import { describe, expect, it } from 'vite-plus/test'

import {
  AnthropicMock,
  assistantReply,
  CHAT_CREDENTIAL,
  sseResponse,
  startChatStream,
} from './chat/helpers'
import {
  appWithExpiredCodexAccount,
  appWithStoredAccounts,
  CODEX_ACCOUNT,
  expectCodexRefreshRotation,
  expectCodexReloginState,
  expectSwitchedProviderCalls,
  installCodexStoreCleanup,
  runTurnOn,
  storedCodexCredential,
  stubDualProviderFetch,
  SWITCH_HISTORY,
  USER_HI,
} from './codex/harness'
import { postJson } from './helpers'
import {
  codexAccessToken,
  codexReply,
  codexTokenResponse,
  mockOpenAiCodexApi,
  OpenAiCodexMock,
} from './openai-codex/helpers'
import { expectDelta, expectDoneText } from './sse'

installCodexStoreCleanup()

/**
 * Catalog, token-refresh, and provider-switching seams for the OpenAI Codex
 * provider (ticket #27): the real Hono app in-process over a temp-file
 * credential store with auth.openai.com / chatgpt.com mocked at
 * globalThis.fetch. See codex-harness.ts for the shared fixtures and
 * codex-login.test.ts for the OAuth login flows.
 */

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
    const { app } = await appWithExpiredCodexAccount()

    const chat = await startChatStream(app, USER_HI)
    await expectDelta(chat.events, 'fresh')
    const done = await expectDoneText(chat.events, 'fresh')

    // The turn ran on the Codex selection with exact attribution.
    expect(done).toMatchObject({
      provider: 'openai-codex',
      account: CODEX_ACCOUNT.key,
      model: 'gpt-5.6-luna',
    })
    expectCodexRefreshRotation(calls, refreshedToken)
  })

  it('surfaces a re-login state when the Codex refresh fails', async () => {
    mockOpenAiCodexApi({
      token: () =>
        Response.json(
          { error: 'invalid_grant', error_description: 'Refresh token expired' },
          { status: 400 },
        ),
    })
    const { app } = await appWithExpiredCodexAccount()

    const chat = await postJson(app, '/chat', { messages: USER_HI })
    expect(chat.status).toBe(401)
    await expectCodexReloginState(app)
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
    stubDualProviderFetch(anthropic, codex)
    const { app } = await appWithStoredAccounts([
      { provider: 'openai-codex', credential: storedCodexCredential() },
      { provider: 'anthropic', credential: { ...CHAT_CREDENTIAL, email: 'ada@example.com' } },
    ])

    // Turn 1 on Claude.
    const firstDone = await runTurnOn(app, {
      selection: {
        provider: 'anthropic',
        account: 'email:ada@example.com',
        model: 'claude-fable-5',
      },
      messages: USER_HI,
      text: 'Claude here',
    })
    expect(firstDone).toMatchObject({
      provider: 'anthropic',
      account: 'email:ada@example.com',
      model: 'claude-fable-5',
    })

    // Turn 2 on Codex: the active selection applies to the next turn only,
    // and the gui resends the history with the first turn's attribution.
    const secondDone = await runTurnOn(app, {
      selection: { provider: 'openai-codex', account: CODEX_ACCOUNT.key, model: 'gpt-5.6-sol' },
      messages: SWITCH_HISTORY,
      text: 'Codex here',
    })
    expect(secondDone).toMatchObject({
      provider: 'openai-codex',
      account: CODEX_ACCOUNT.key,
      model: 'gpt-5.6-sol',
    })

    expectSwitchedProviderCalls(anthropic, codex)
  })
})
