import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { AUTH_SCHEMA_VERSION, createCredentialStore } from '@moko/agent-auth'
import type { AuthCredential, StoredAuthCredential } from '@moko/agent-auth'
import { afterEach, describe, expect, it } from 'vite-plus/test'

/**
 * Credential store behavior at the agent-auth package's public API seam:
 * schema/version ladder, upsert/replace/delete semantics, persistence across
 * reopen (the restart guarantee), owner-only permissions, and the
 * active-selection settings row. No table poking — everything observable
 * goes through the store interface.
 */

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function tempDbPath(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'moko-store-test-'))
  dirs.push(dir)
  return join(dir, 'agent-auth.db')
}

function oauth(overrides: Partial<Extract<AuthCredential, { type: 'oauth' }>> = {}) {
  return {
    type: 'oauth' as const,
    refresh: 'refresh-1',
    access: 'access-1',
    expires: Date.now() + 3_600_000,
    ...overrides,
  }
}

function identityOf(row: StoredAuthCredential): string {
  const { credential } = row
  if (credential.type !== 'oauth') {
    throw new Error('expected an oauth row')
  }
  return `${credential.email ?? 'no-email'}|${credential.orgId ?? 'no-org'}`
}

describe('schema and migration ladder', () => {
  it('opens a fresh database at the current schema version', async () => {
    const store = createCredentialStore(await tempDbPath())
    try {
      expect(store.listAuthCredentials()).toEqual([])
      expect(AUTH_SCHEMA_VERSION).toBe(1)
    } finally {
      store.close()
    }
  })

  it('reopening an existing database is idempotent (no re-migration)', async () => {
    const path = await tempDbPath()
    const first = createCredentialStore(path)
    first.upsertAuthCredential('anthropic', oauth({ email: 'a@example.com' }))
    first.close()

    const second = createCredentialStore(path)
    try {
      expect(second.listAuthCredentials('anthropic')).toHaveLength(1)
    } finally {
      second.close()
    }
  })
})

describe('file custody', () => {
  it('creates the database with owner-only permissions', async () => {
    const path = await tempDbPath()
    const store = createCredentialStore(path)
    store.close()
    const { mode } = await stat(path)
    expect(mode & 0o777).toBe(0o600)
  })
})

async function insertsDistinctIdentities(): Promise<void> {
  const store = createCredentialStore(await tempDbPath())
  try {
    const personal = oauth({ email: 'me@example.com', orgId: 'org-personal' })
    const work = oauth({
      email: 'me@example.com',
      orgId: 'org-work',
      refresh: 'refresh-2',
      access: 'access-2',
    })
    store.upsertAuthCredential('anthropic', personal)
    const rows = store.upsertAuthCredential('anthropic', work)
    // Same email, different orgs: two subscriptions side by side.
    expect(rows).toHaveLength(2)
    expect(new Set(rows.map((row) => identityOf(row)))).toEqual(
      new Set(['me@example.com|org-personal', 'me@example.com|org-work']),
    )
  } finally {
    store.close()
  }
}

async function replacesSameIdentityInPlace(): Promise<void> {
  const store = createCredentialStore(await tempDbPath())
  try {
    const [first] = store.upsertAuthCredential(
      'anthropic',
      oauth({ email: 'me@example.com', orgId: 'org-personal' }),
    )
    const second = store.upsertAuthCredential(
      'anthropic',
      oauth({
        email: 'me@example.com',
        orgId: 'org-personal',
        refresh: 'rotated',
        access: 'new',
      }),
    )
    expect(second).toHaveLength(1)
    expect(second[0]?.id).toBe(first?.id)
    expect(second[0]?.credential).toMatchObject({ refresh: 'rotated', access: 'new' })
  } finally {
    store.close()
  }
}

async function claimsLegacyOrglessRow(): Promise<void> {
  const store = createCredentialStore(await tempDbPath())
  try {
    const [legacy] = store.upsertAuthCredential('anthropic', oauth({ email: 'me@example.com' }))
    const upgraded = store.upsertAuthCredential(
      'anthropic',
      oauth({ email: 'me@example.com', orgId: 'org-personal' }),
    )
    expect(upgraded).toHaveLength(1)
    expect(upgraded[0]?.id).toBe(legacy?.id)
  } finally {
    store.close()
  }
}

async function keepsApiKeyRowsWhenOAuthLoginLands(): Promise<void> {
  const store = createCredentialStore(await tempDbPath())
  try {
    const [apiKey] = store.upsertAuthCredential('anthropic', { type: 'api_key', key: 'sk-key' })
    const rows = store.upsertAuthCredential('anthropic', oauth({ email: 'me@example.com' }))
    // Mixed accounts (spec #29): the OAuth login claims only its own
    // identity — the unrelated API-key account survives untouched.
    expect(rows).toHaveLength(2)
    expect(rows.map((row) => row.id)).toContain(apiKey?.id)
    expect(rows.find((row) => row.credential.type === 'api_key')?.credential).toMatchObject({
      type: 'api_key',
      key: 'sk-key',
    })
  } finally {
    store.close()
  }
}

async function keepsApiKeyRowAcrossSameIdentityOAuthRelogin(): Promise<void> {
  const store = createCredentialStore(await tempDbPath())
  try {
    store.upsertAuthCredential('anthropic', { type: 'api_key', key: 'sk-key' })
    store.upsertAuthCredential('anthropic', oauth({ email: 'me@example.com' }))
    const rows = store.upsertAuthCredential(
      'anthropic',
      oauth({ email: 'me@example.com', refresh: 'rotated', access: 'new' }),
    )
    // Same-identity OAuth re-login replaces its own row in place; the
    // API-key sibling still stands.
    expect(rows).toHaveLength(2)
    expect(rows.find((row) => row.credential.type === 'oauth')?.credential).toMatchObject({
      refresh: 'rotated',
    })
  } finally {
    store.close()
  }
}

async function neverClobbersOrgScopedRow(): Promise<void> {
  const store = createCredentialStore(await tempDbPath())
  try {
    store.upsertAuthCredential(
      'anthropic',
      oauth({ email: 'me@example.com', orgId: 'org-personal' }),
    )
    const rows = store.upsertAuthCredential('anthropic', oauth({ email: 'me@example.com' }))
    expect(rows).toHaveLength(2)
  } finally {
    store.close()
  }
}

async function keepsDistinctWorkspaceMembersAsSeparateAccounts(): Promise<void> {
  const store = createCredentialStore(await tempDbPath())
  try {
    // One ChatGPT workspace, two member emails: the workspace id
    // (chatgpt_account_id) is the shared org scope, so the per-user
    // identity is the email qualified with the workspace.
    const ada = oauth({
      email: 'ada@example.com',
      accountId: 'chatgpt-acc-1',
      orgId: 'chatgpt-acc-1',
      orgName: 'plus',
    })
    const grace = oauth({
      email: 'grace@example.com',
      accountId: 'chatgpt-acc-1',
      orgId: 'chatgpt-acc-1',
      orgName: 'plus',
      refresh: 'refresh-2',
      access: 'access-2',
    })
    store.upsertAuthCredential('openai-codex', ada)
    const rows = store.upsertAuthCredential('openai-codex', grace)
    expect(rows).toHaveLength(2)
    expect(new Set(rows.map((row) => identityOf(row)))).toEqual(
      new Set(['ada@example.com|chatgpt-acc-1', 'grace@example.com|chatgpt-acc-1']),
    )
  } finally {
    store.close()
  }
}

async function replacesSameWorkspaceMemberInPlace(): Promise<void> {
  const store = createCredentialStore(await tempDbPath())
  try {
    const [first] = store.upsertAuthCredential(
      'openai-codex',
      oauth({
        email: 'ada@example.com',
        accountId: 'chatgpt-acc-1',
        orgId: 'chatgpt-acc-1',
      }),
    )
    const second = store.upsertAuthCredential(
      'openai-codex',
      oauth({
        email: 'ada@example.com',
        accountId: 'chatgpt-acc-1',
        orgId: 'chatgpt-acc-1',
        refresh: 'rotated',
        access: 'new',
      }),
    )
    // Same workspace member re-login: one row, replaced in place — the
    // repeated workspace id in the account slot is the provider's canonical
    // claim, not a conflicting identity.
    expect(second).toHaveLength(1)
    expect(second[0]?.id).toBe(first?.id)
    expect(second[0]?.credential).toMatchObject({ refresh: 'rotated' })
  } finally {
    store.close()
  }
}

async function claimsLegacyWorkspaceKeyedRow(): Promise<void> {
  const store = createCredentialStore(await tempDbPath())
  try {
    // A pre-org-scope row keyed by the bare workspace id, as stored before
    // the Codex identity key qualified the email with the workspace.
    const [legacy] = store.upsertAuthCredential(
      'openai-codex',
      oauth({ email: 'ada@example.com', accountId: 'chatgpt-acc-1' }),
    )
    const upgraded = store.upsertAuthCredential(
      'openai-codex',
      oauth({
        email: 'ada@example.com',
        accountId: 'chatgpt-acc-1',
        orgId: 'chatgpt-acc-1',
      }),
    )
    expect(upgraded).toHaveLength(1)
    expect(upgraded[0]?.id).toBe(legacy?.id)
  } finally {
    store.close()
  }
}

describe('upsert semantics', () => {
  it('inserts distinct identities as separate provider accounts', insertsDistinctIdentities)
  it('replaces the same identity in place on re-login', replacesSameIdentityInPlace)
  it('lets an org-scoped identity claim a legacy org-less row', claimsLegacyOrglessRow)
  it(
    'keeps api_key rows when an OAuth login lands for the provider',
    keepsApiKeyRowsWhenOAuthLoginLands,
  )
  it(
    'keeps the api_key row across a same-identity OAuth re-login',
    keepsApiKeyRowAcrossSameIdentityOAuthRelogin,
  )
  it('an org-less re-login never clobbers an org-scoped row', neverClobbersOrgScopedRow)
})

describe('openai-codex workspace identity', () => {
  it(
    'keeps distinct workspace members as separate accounts',
    keepsDistinctWorkspaceMembersAsSeparateAccounts,
  )
  it('replaces the same workspace member in place on re-login', replacesSameWorkspaceMemberInPlace)
  it('claims a legacy workspace-keyed row on the org-scoped upgrade', claimsLegacyWorkspaceKeyedRow)
})

describe('soft delete', () => {
  it('logout hides rows from listing, is idempotent, and survives reopen', async () => {
    const path = await tempDbPath()
    const store = createCredentialStore(path)
    store.upsertAuthCredential('anthropic', oauth({ email: 'me@example.com' }))
    store.deleteAuthCredentials('anthropic', 'logout')
    expect(store.listAuthCredentials()).toEqual([])

    const reopened = createCredentialStore(path)
    try {
      expect(reopened.listAuthCredentials()).toEqual([])
      // Deleting again is a no-op, not an error.
      reopened.deleteAuthCredentials('anthropic', 'logout')
    } finally {
      reopened.close()
    }
  })

  it('deleteAuthCredential removes one row and returns false when already gone', async () => {
    const store = createCredentialStore(await tempDbPath())
    try {
      const [row] = store.upsertAuthCredential('anthropic', oauth({ email: 'me@example.com' }))
      expect(row).toBeDefined()
      expect(store.deleteAuthCredential(row?.id ?? -1, 'disabled')).toBe(true)
      expect(store.listAuthCredentials()).toEqual([])
      expect(store.deleteAuthCredential(row?.id ?? -1, 'disabled')).toBe(false)
    } finally {
      store.close()
    }
  })
})

describe('updateAuthCredential', () => {
  it('rewrites a row in place (the refresh persistence path)', async () => {
    const store = createCredentialStore(await tempDbPath())
    try {
      const [row] = store.upsertAuthCredential('anthropic', oauth({ email: 'me@example.com' }))
      const updated = store.updateAuthCredential(
        row?.id ?? -1,
        oauth({ email: 'me@example.com', refresh: 'rotated', access: 'rotated-access' }),
      )
      expect(updated.id).toBe(row?.id)
      expect(updated.credential).toMatchObject({ refresh: 'rotated' })
    } finally {
      store.close()
    }
  })

  it('throws when updating a disabled row', async () => {
    const store = createCredentialStore(await tempDbPath())
    try {
      const [row] = store.upsertAuthCredential('anthropic', oauth())
      store.deleteAuthCredential(row?.id ?? -1, 'disabled')
      expect(() => store.updateAuthCredential(row?.id ?? -1, oauth())).toThrow(
        'No active credential row',
      )
    } finally {
      store.close()
    }
  })
})

describe('replaceAuthCredentials', () => {
  it('replaces the provider row set transactionally', async () => {
    const store = createCredentialStore(await tempDbPath())
    try {
      store.upsertAuthCredential('anthropic', oauth({ email: 'old@example.com' }))
      const rows = store.replaceAuthCredentials('anthropic', [oauth({ email: 'new@example.com' })])
      expect(rows).toHaveLength(1)
      expect(rows[0]?.credential).toMatchObject({ email: 'new@example.com' })
    } finally {
      store.close()
    }
  })
})

describe('active selection', () => {
  it('round-trips the (provider, account, model) triple', async () => {
    const path = await tempDbPath()
    const store = createCredentialStore(path)
    expect(store.getActiveSelection()).toBeUndefined()
    store.setActiveSelection({ provider: 'anthropic', rowId: 7, model: 'claude-sonnet-5-5' })
    store.close()

    const reopened = createCredentialStore(path)
    try {
      expect(reopened.getActiveSelection()).toEqual({
        provider: 'anthropic',
        rowId: 7,
        model: 'claude-sonnet-5-5',
      })
    } finally {
      reopened.close()
    }
  })
})

describe('persistence across restart', () => {
  it('accounts survive a full close/reopen cycle', async () => {
    const path = await tempDbPath()
    const store = createCredentialStore(path)
    store.upsertAuthCredential('anthropic', oauth({ email: 'me@example.com', orgId: 'org-1' }))
    store.close()

    const restarted = createCredentialStore(path)
    try {
      const rows = restarted.listAuthCredentials('anthropic')
      expect(rows).toHaveLength(1)
      expect(rows[0]?.credential).toMatchObject({ email: 'me@example.com' })
    } finally {
      restarted.close()
    }
  })
})
