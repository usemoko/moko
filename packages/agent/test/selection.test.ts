import { createCredentialStore } from '@moko/agent-auth'
import type { AuthCredentialStore } from '@moko/agent-auth'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createAgentApp } from '../src/index'
import type { AgentApp } from '../src/index'
import { createSession } from '../src/session'
import {
  assistantReply,
  CHAT_CREDENTIAL,
  mockAnthropicApi,
  sseResponse,
  startChatStream,
} from './chat-helpers'
import { createTempCredentialStore, postJson } from './helpers'
import type { TempCredentialStore } from './helpers'
import { expectDelta, expectDoneText, expectSseOk } from './sse'

/**
 * Seam tests for the active model selection (spec #21, ticket #26): the
 * persisted (provider, account, model) triple is owned by the sidecar,
 * exposed through /auth/status, changed through /auth/selection, cataloged
 * for the picker through /auth/models, and applied to the next chat turn —
 * while each assistant message keeps the attribution of the turn that
 * produced it. Accounts are seeded through the agent-auth store's public
 * API (the same write path login uses); pi internals and store tables are
 * never touched directly.
 */

let temp = undefined as TempCredentialStore | undefined
const stores: AuthCredentialStore[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  await temp?.cleanup(stores.splice(0))
  temp = undefined
})

/** A seeded OAuth credential row payload. */
type SeedOAuthCredential = {
  type: 'oauth'
  refresh: string
  access: string
  expires: number
  email?: string
}

/** One recorded picker model entry. */
interface ModelEntry {
  id: string
  name: string
}

/** One recorded provider entry of the picker catalog. */
interface ProviderModelsEntry {
  provider: string
  models: ModelEntry[]
}

/** The public active-selection triple as exchanged with the gui. */
interface ActiveSelectionBody {
  provider: string
  account: string
  model: string
}

/** One account as reported by /auth/status. */
interface StatusAccount {
  provider: string
  type: string
  key: string
  email?: string
}

/** Reads /auth/status as a typed body. */
async function authStatus(app: AgentApp): Promise<{
  accounts: StatusAccount[]
  selection: ActiveSelectionBody | null
}> {
  const status = await app.request('http://127.0.0.1/auth/status')
  return (await status.json()) as {
    accounts: StatusAccount[]
    selection: ActiveSelectionBody | null
  }
}

/** Reads /auth/models as a typed body. */
async function pickerCatalog(app: AgentApp): Promise<ProviderModelsEntry[]> {
  const response = await app.request('http://127.0.0.1/auth/models')
  const body = (await response.json()) as { providers: ProviderModelsEntry[] }
  return body.providers
}

// Seeds provider accounts and serves them through a fresh session/app.
async function appWithAccounts(
  credentials: SeedOAuthCredential[] = [CHAT_CREDENTIAL],
): Promise<{ app: AgentApp; store: AuthCredentialStore }> {
  temp = await createTempCredentialStore()
  const store = createCredentialStore(temp.path)
  stores.push(store)
  for (const credential of credentials) {
    store.upsertAuthCredential('anthropic', credential)
  }
  return { app: createAgentApp({ session: createSession({ credentialStore: store }) }), store }
}

/** An OAuth credential for a distinct account (identity keyed by email). */
function accountCredential(email: string): SeedOAuthCredential {
  return { ...CHAT_CREDENTIAL, email }
}

/** Reads the single account's public key from the status payload. */
async function onlyAccountKey(app: AgentApp): Promise<string> {
  const status = await authStatus(app)
  const [account] = status.accounts
  expect(account).toBeDefined()
  return account?.key ?? ''
}

const USER_HI = [{ role: 'user', content: 'Hi' }]

describe('GET /auth/status selection exposure', () => {
  it('reports no selection while no account exists', async () => {
    const { app } = await appWithAccounts([])

    const status = await authStatus(app)
    expect(status.accounts).toEqual([])
    expect(status.selection).toBeNull()
  })

  it('defaults to the only account and the provider’s first catalog model', async () => {
    const { app } = await appWithAccounts([accountCredential('ada@example.com')])

    const status = await authStatus(app)
    // The selection references the account by its public key — the same key
    // the status payload exposes, never a credential-store row id.
    expect(status.selection).toEqual({
      provider: 'anthropic',
      account: status.accounts[0]?.key,
      model: 'claude-fable-5',
    })
    expect(typeof status.accounts[0]?.key).toBe('string')
  })

  it('reports no default when several accounts exist and none is persisted', async () => {
    const { app } = await appWithAccounts([
      accountCredential('ada@example.com'),
      accountCredential('grace@example.com'),
    ])

    const status = await authStatus(app)
    expect(status.accounts).toHaveLength(2)
    expect(status.selection).toBeNull()
  })

  it('falls back to the single-account default when the persisted account was removed', async () => {
    const { app, store } = await appWithAccounts([
      accountCredential('ada@example.com'),
      accountCredential('grace@example.com'),
    ])
    const [ada] = store.listAuthCredentials('anthropic')
    store.setActiveSelection({
      provider: 'anthropic',
      accountId: ada?.id ?? 0,
      model: 'claude-haiku-4-5',
    })
    if (ada) {
      store.deleteAuthCredential(ada.id, 'removed in test')
    }

    const status = await authStatus(app)
    expect(status.accounts).toHaveLength(1)
    expect(status.selection).toEqual({
      provider: 'anthropic',
      account: status.accounts[0]?.key,
      model: 'claude-fable-5',
    })
  })
})

describe('active selection persistence', () => {
  it('reads the persisted selection through a fresh sidecar over the same store', async () => {
    const { store } = await appWithAccounts([accountCredential('ada@example.com')])
    const [row] = store.listAuthCredentials('anthropic')
    store.setActiveSelection({
      provider: 'anthropic',
      accountId: row?.id ?? 0,
      model: 'claude-haiku-4-5',
    })

    // Simulate a sidecar restart: a brand-new session over the same
    // credential store file reports the persisted selection.
    const reopened = createCredentialStore(temp?.path)
    stores.push(reopened)
    const restarted = createAgentApp({ session: createSession({ credentialStore: reopened }) })

    const status = await authStatus(restarted)
    expect(status.selection).toEqual({
      provider: 'anthropic',
      account: status.accounts[0]?.key,
      model: 'claude-haiku-4-5',
    })
  })
})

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

describe('chat on the active selection', () => {
  it('sends turns with the selected model and attributes each reply to it', async () => {
    const api = mockAnthropicApi({
      messages: () => sseResponse(assistantReply('Hello')),
    })
    const { app } = await appWithAccounts([accountCredential('ada@example.com')])
    const account = await onlyAccountKey(app)

    // First turn runs on the default selection (first catalog model).
    const first = await startChatStream(app, USER_HI)
    expectSseOk(first.response)
    await expectDelta(first.events, 'Hello')
    const firstDone = await expectDoneText(first.events, 'Hello')
    expect(firstDone).toMatchObject({
      provider: 'anthropic',
      account,
      model: 'claude-fable-5',
    })
    expect(api.messages[0]?.body.model).toBe('claude-fable-5')

    // Switch the selection mid-conversation: only the next turn changes.
    const switched = await postJson(app, '/auth/selection', {
      provider: 'anthropic',
      account,
      model: 'claude-haiku-4-5',
    })
    expect(switched.status).toBe(204)

    const history = [...USER_HI, { role: 'assistant', content: 'Hello' }]
    const second = await startChatStream(app, history)
    await expectDelta(second.events, 'Hello')
    const secondDone = await expectDoneText(second.events, 'Hello')
    expect(secondDone).toMatchObject({
      provider: 'anthropic',
      account,
      model: 'claude-haiku-4-5',
    })
    expect(api.messages[1]?.body.model).toBe('claude-haiku-4-5')
    // The first turn's recorded attribution is unaffected by the switch.
    expect(firstDone.model).toBe('claude-fable-5')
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
