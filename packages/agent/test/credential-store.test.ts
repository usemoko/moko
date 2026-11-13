import { mkdtempSync, rmSync, statSync } from 'node:fs'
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

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function tempDbPath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'moko-store-test-'))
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
  const credential = row.credential
  if (credential.type !== 'oauth') throw new Error('expected an oauth row')
  return `${credential.email ?? 'no-email'}|${credential.orgId ?? 'no-org'}`
}

describe('schema and migration ladder', () => {
  it('opens a fresh database at the current schema version', () => {
    const store = createCredentialStore(tempDbPath())
    try {
      expect(store.listAuthCredentials()).toEqual([])
      expect(AUTH_SCHEMA_VERSION).toBe(1)
    } finally {
      store.close()
    }
  })

  it('reopening an existing database is idempotent (no re-migration)', () => {
    const path = tempDbPath()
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
  it('creates the database with owner-only permissions', () => {
    const path = tempDbPath()
    const store = createCredentialStore(path)
    store.close()
    expect(statSync(path).mode & 0o777).toBe(0o600)
  })
})

describe('upsert semantics', () => {
  it('inserts distinct identities as separate provider accounts', () => {
    const store = createCredentialStore(tempDbPath())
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
      expect(new Set(rows.map(identityOf))).toEqual(
        new Set(['me@example.com|org-personal', 'me@example.com|org-work']),
      )
    } finally {
      store.close()
    }
  })

  it('replaces the same identity in place on re-login', () => {
    const store = createCredentialStore(tempDbPath())
    try {
      const first = store.upsertAuthCredential(
        'anthropic',
        oauth({ email: 'me@example.com', orgId: 'org-personal' }),
      )[0]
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
  })

  it('lets an org-scoped identity claim a legacy org-less row', () => {
    const store = createCredentialStore(tempDbPath())
    try {
      const legacy = store.upsertAuthCredential('anthropic', oauth({ email: 'me@example.com' }))[0]
      const upgraded = store.upsertAuthCredential(
        'anthropic',
        oauth({ email: 'me@example.com', orgId: 'org-personal' }),
      )
      expect(upgraded).toHaveLength(1)
      expect(upgraded[0]?.id).toBe(legacy?.id)
    } finally {
      store.close()
    }
  })

  it('replaces api_key rows when an OAuth login lands for the provider', () => {
    const store = createCredentialStore(tempDbPath())
    try {
      store.upsertAuthCredential('anthropic', { type: 'api_key', key: 'sk-key' })
      const rows = store.upsertAuthCredential('anthropic', oauth({ email: 'me@example.com' }))
      expect(rows).toHaveLength(1)
      expect(rows[0]?.credential.type).toBe('oauth')
    } finally {
      store.close()
    }
  })

  it('an org-less re-login never clobbers an org-scoped row', () => {
    const store = createCredentialStore(tempDbPath())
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
  })
})

describe('soft delete', () => {
  it('logout hides rows from listing, is idempotent, and survives reopen', () => {
    const path = tempDbPath()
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

  it('deleteAuthCredential removes one row and returns false when already gone', () => {
    const store = createCredentialStore(tempDbPath())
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
  it('rewrites a row in place (the refresh persistence path)', () => {
    const store = createCredentialStore(tempDbPath())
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

  it('throws when updating a disabled row', () => {
    const store = createCredentialStore(tempDbPath())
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
  it('replaces the provider row set transactionally', () => {
    const store = createCredentialStore(tempDbPath())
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
  it('round-trips the (provider, account, model) triple', () => {
    const path = tempDbPath()
    const store = createCredentialStore(path)
    expect(store.getActiveSelection()).toBeUndefined()
    store.setActiveSelection({ provider: 'anthropic', accountId: 7, model: 'claude-sonnet-5-5' })
    store.close()

    const reopened = createCredentialStore(path)
    try {
      expect(reopened.getActiveSelection()).toEqual({
        provider: 'anthropic',
        accountId: 7,
        model: 'claude-sonnet-5-5',
      })
    } finally {
      reopened.close()
    }
  })
})

describe('persistence across restart', () => {
  it('accounts survive a full close/reopen cycle', () => {
    const path = tempDbPath()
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
