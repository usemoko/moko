import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import { assistantReply, mockAnthropicApi, sseResponse, startChatStream } from './chat/helpers'
import type { AnthropicCalls } from './chat/helpers'
import { postJson } from './helpers'
import { createSelectionHarness, USER_HI } from './selection/harness'
import { expectDelta, expectDoneText, expectSseOk } from './sse'

/**
 * Selection route tests (spec #21, ticket #26): POST /auth/selection
 * validation and persistence, the /auth/models picker catalog, and chat
 * turns running on (and attributed to) the active selection. Status
 * exposure and restart persistence live in selection.test.ts.
 */

const selection = createSelectionHarness()

afterEach(async () => {
  vi.unstubAllGlobals()
  await selection.dispose()
})

const { appWithAccounts, accountCredential, onlyAccountKey, authStatus, pickerCatalog } = selection

describe('POST /auth/selection', () => {
  it('persists a valid selection and reports it through status', async () => {
    const { app } = await appWithAccounts([accountCredential('ada@example.com')])
    const account = await onlyAccountKey(app)

    const response = await postJson(app, '/auth/selection', {
      provider: 'anthropic',
      account,
      model: 'claude-haiku-4-5',
    })
    expect(response.status).toBe(204)

    const status = await authStatus(app)
    expect(status.selection).toEqual({
      provider: 'anthropic',
      account,
      model: 'claude-haiku-4-5',
    })
  })

  it('rejects an unknown account with 404', async () => {
    const { app } = await appWithAccounts([accountCredential('ada@example.com')])

    const response = await postJson(app, '/auth/selection', {
      provider: 'anthropic',
      account: 'email:nobody@example.com',
      model: 'claude-haiku-4-5',
    })
    expect(response.status).toBe(404)
  })

  it('rejects a model outside the provider catalog with 404', async () => {
    const { app } = await appWithAccounts([accountCredential('ada@example.com')])
    const account = await onlyAccountKey(app)

    const response = await postJson(app, '/auth/selection', {
      provider: 'anthropic',
      account,
      model: 'not-a-model',
    })
    expect(response.status).toBe(404)
  })

  it('rejects a malformed body with 400', async () => {
    const { app } = await appWithAccounts([accountCredential('ada@example.com')])

    const response = await postJson(app, '/auth/selection', { provider: 'anthropic' })
    expect(response.status).toBe(400)
  })
})

describe('GET /auth/models picker catalog', () => {
  it('is empty while no account is configured', async () => {
    const { app } = await appWithAccounts([])

    expect(await pickerCatalog(app)).toEqual([])
  })

  it('lists only providers with configured auth', async () => {
    const { app } = await appWithAccounts([accountCredential('ada@example.com')])

    const providers = await pickerCatalog(app)
    expect(providers).toHaveLength(1)
    const [entry] = providers
    expect(entry?.provider).toBe('anthropic')
    expect(entry?.models.length).toBeGreaterThan(0)
    // Catalog entries carry id + display name for the picker.
    expect(entry?.models[0]).toEqual({ id: expect.any(String), name: expect.any(String) })
  })

  it('drops a provider’s models when its last account is removed', async () => {
    const { app, store } = await appWithAccounts([accountCredential('ada@example.com')])
    expect(await pickerCatalog(app)).toHaveLength(1)

    for (const row of store.listAuthCredentials('anthropic')) {
      store.deleteAuthCredential(row.id, 'removed in test')
    }

    expect(await pickerCatalog(app)).toEqual([])
  })
})

/**
 * Runs one chat turn and asserts the reply is streamed and attributed to
 * the given active selection.
 *
 * @param {object} options - the turn inputs.
 * @param {AgentApp} options.app - the in-process app.
 * @param {unknown[]} options.messages - the conversation messages.
 * @param {string} options.account - the expected account public key.
 * @param {string} options.model - the expected active model.
 * @returns {Promise<{ model: string }>} the turn's attribution payload.
 */
async function runTurnOnModel({
  app,
  messages,
  account,
  model,
}: {
  app: AgentApp
  messages: unknown[]
  account: string
  model: string
}): Promise<{ model: string }> {
  const stream = await startChatStream(app, messages)
  expectSseOk(stream.response)
  await expectDelta(stream.events, 'Hello')
  const done = await expectDoneText(stream.events, 'Hello')
  expect(done).toMatchObject({ provider: 'anthropic', account, model })
  return done
}

/**
 * Asserts the recorded turn on the Anthropic mock used the given model.
 *
 * @param {AnthropicCalls} api - the recorded endpoint calls.
 * @param {number} index - the zero-based turn index.
 * @param {string} model - the expected request model.
 * @returns {void}
 */
function expectTurnModel(api: AnthropicCalls, index: number, model: string): void {
  expect(api.messages[index]?.body.model).toBe(model)
}

/**
 * Posts a selection switch and expects it to persist (204).
 *
 * @param {AgentApp} app - the in-process app.
 * @param {string} account - the account public key to select.
 * @param {string} model - the catalog model to select.
 * @returns {Promise<void>}
 */
async function switchSelection(app: AgentApp, account: string, model: string): Promise<void> {
  const response = await postJson(app, '/auth/selection', {
    provider: 'anthropic',
    account,
    model,
  })
  expect(response.status).toBe(204)
}

describe('chat on the active selection', () => {
  it('sends turns with the selected model and attributes each reply to it', async () => {
    const api = mockAnthropicApi({
      messages: () => sseResponse(assistantReply('Hello')),
    })
    const { app } = await appWithAccounts([accountCredential('ada@example.com')])
    const account = await onlyAccountKey(app)

    // First turn runs on the default selection (first catalog model).
    const first = await runTurnOnModel({ app, messages: USER_HI, account, model: 'claude-fable-5' })

    // Switch the selection mid-conversation: only the next turn changes.
    await switchSelection(app, account, 'claude-haiku-4-5')

    const history = [...USER_HI, { role: 'assistant', content: 'Hello' }]
    await runTurnOnModel({ app, messages: history, account, model: 'claude-haiku-4-5' })
    expectTurnModel(api, 0, 'claude-fable-5')
    expectTurnModel(api, 1, 'claude-haiku-4-5')
    // The first turn's recorded attribution is unaffected by the switch.
    expect(first.model).toBe('claude-fable-5')
  })

  it('rejects the turn with 409 while several accounts exist and no selection is set', async () => {
    const { app } = await appWithAccounts([
      accountCredential('ada@example.com'),
      accountCredential('grace@example.com'),
    ])

    const response = await postJson(app, '/chat', { messages: USER_HI })
    expect(response.status).toBe(409)
    const body = (await response.json()) as { error?: string }
    expect(body.error).toContain('select')
  })
})
