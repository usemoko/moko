import { createCredentialStore } from '@moko/agent-auth'
import { describe, expect, it } from 'vite-plus/test'

import { identityOf, oauth, tempDbPath } from './credential-store/helpers.ts'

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
