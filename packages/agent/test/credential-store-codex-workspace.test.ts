import { createCredentialStore } from '@moko/agent-auth'
import { describe, expect, it } from 'vite-plus/test'

import { identityOf, oauth, tempDbPath } from './credential-store-helpers.ts'

/**
 * OpenAI Codex workspace identity semantics: the ChatGPT workspace id
 * (chatgpt_account_id) is the shared org scope, so distinct member emails
 * inside one workspace are separate accounts while the same member re-login
 * replaces its row in place.
 */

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

describe('openai-codex workspace identity', () => {
  it(
    'keeps distinct workspace members as separate accounts',
    keepsDistinctWorkspaceMembersAsSeparateAccounts,
  )
  it('replaces the same workspace member in place on re-login', replacesSameWorkspaceMemberInPlace)
  it('claims a legacy workspace-keyed row on the org-scoped upgrade', claimsLegacyWorkspaceKeyedRow)
})
