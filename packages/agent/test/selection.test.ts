import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createSelectionHarness } from './selection-harness'

/**
 * Seam tests for the active model selection (spec #21, ticket #26): the
 * persisted (provider, account, model) triple is owned by the sidecar and
 * exposed through /auth/status; selection persistence survives a sidecar
 * restart over the same credential store. Accounts are seeded through the
 * agent-auth store's public API (the same write path login uses); pi
 * internals and store tables are never touched directly. Selection
 * mutation, the picker catalog, and chat behavior live in
 * selection-routes.test.ts.
 */

const selection = createSelectionHarness()

afterEach(async () => {
  vi.unstubAllGlobals()
  await selection.dispose()
})

const { appWithAccounts, accountCredential, authStatus } = selection

describe('GET /auth/status default selection', () => {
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
})

describe('GET /auth/status with multiple accounts', () => {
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
    const restarted = selection.reopen()

    const status = await authStatus(restarted)
    expect(status.selection).toEqual({
      provider: 'anthropic',
      account: status.accounts[0]?.key,
      model: 'claude-haiku-4-5',
    })
  })
})
