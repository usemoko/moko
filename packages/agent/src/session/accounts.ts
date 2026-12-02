import type { Credential } from '@earendil-works/pi-ai'
import { credentialAccountKey } from '@moko/agent-auth'
import type { AuthCredential, AuthCredentialStore, StoredAuthCredential } from '@moko/agent-auth'

import { isGroundingEligible } from '../grounding/policy.js'
import { defaultModelId, modelsForAccount } from './catalog.js'
import { swapIntoSlot } from './turn.js'
import type { ProviderAccount, SessionContext } from './types.js'

function accountKeyOf(row: StoredAuthCredential): string {
  return credentialAccountKey(row.provider, row.credential)
}

function markAccountGroundingIneligible(
  store: AuthCredentialStore,
  provider: string,
  account: string,
): void {
  store.markGroundingIneligible(provider, account)
}

function toProviderAccount(
  row: StoredAuthCredential,
  store?: AuthCredentialStore,
): ProviderAccount {
  const key = accountKeyOf(row)
  const baseEligible = isGroundingEligible(row.provider, row.credential.type)
  const blocked = store !== undefined && store.isGroundingIneligible(row.provider, key)
  const groundingEligible = baseEligible && !blocked

  if (row.credential.type === 'api_key') {
    return {
      provider: row.provider,
      type: 'api_key',
      key,
      groundingEligible,
    }
  }
  return {
    provider: row.provider,
    type: 'oauth',
    key,
    groundingEligible,
    ...(row.credential.email ? { email: row.credential.email } : {}),
    ...(row.credential.orgName ? { orgName: row.credential.orgName } : {}),
  }
}

function findAccountRow(
  ctx: SessionContext,
  provider: string,
  account: string,
): StoredAuthCredential | undefined {
  return ctx.credentialStore
    .listAuthCredentials(provider)
    .find((row) => accountKeyOf(row) === account)
}

function findStoredRow(
  rows: StoredAuthCredential[],
  provider: string,
  credential: AuthCredential,
): StoredAuthCredential {
  const key = credentialAccountKey(provider, credential)
  const stored = rows.find((row) => accountKeyOf(row) === key)
  if (!stored) {
    throw new Error('Login did not produce a stored provider account')
  }
  return stored
}

function stillActive(ctx: SessionContext, row: StoredAuthCredential): boolean {
  return ctx.credentialStore
    .listAuthCredentials(row.provider)
    .some((candidate) => candidate.id === row.id)
}

async function fallbackSelection(
  ctx: SessionContext,
  excludedId: number,
  preferredProvider: string,
): Promise<{ provider: string; account: string; model: string } | undefined> {
  const rows = ctx.credentialStore.listAuthCredentials()
  const row =
    rows.find(
      (candidate) => candidate.provider === preferredProvider && candidate.id !== excludedId,
    ) ?? rows.find((candidate) => candidate.id !== excludedId)
  if (!row) {
    return undefined
  }
  let models: { id: string; name: string }[]
  try {
    models = await modelsForAccount(ctx, row)
  } catch {
    return undefined
  }
  const model = defaultModelId(row, models)
  if (!model) {
    return undefined
  }
  return { provider: row.provider, account: accountKeyOf(row), model }
}

function listAccounts(ctx: SessionContext): Promise<ProviderAccount[]> {
  return Promise.resolve(
    ctx.credentialStore
      .listAuthCredentials()
      .map((row) => toProviderAccount(row, ctx.credentialStore)),
  )
}

async function rehomeSelection(
  ctx: SessionContext,
  deletedId: number,
  provider: string,
): Promise<void> {
  const persisted = ctx.credentialStore.getActiveSelection()
  if (persisted !== undefined && persisted.rowId !== deletedId) {
    return
  }
  const fallback = await fallbackSelection(ctx, deletedId, provider)
  const fallbackRow =
    fallback === undefined ? undefined : findAccountRow(ctx, fallback.provider, fallback.account)
  if (fallback && fallbackRow) {
    ctx.credentialStore.setActiveSelection({
      provider: fallback.provider,
      rowId: fallbackRow.id,
      model: fallback.model,
    })
  } else {
    ctx.credentialStore.clearActiveSelection()
  }
}

async function syncSlotAfterRemoval(ctx: SessionContext, provider: string): Promise<void> {
  const [first] = ctx.credentialStore.listAuthCredentials(provider)
  await (first
    ? swapIntoSlot(ctx, provider, first.credential as Credential)
    : ctx.models.logout(provider))
}

async function deleteAccount(
  ctx: SessionContext,
  provider: string,
  account: string,
): Promise<boolean> {
  const row = findAccountRow(ctx, provider, account)
  if (!row) {
    return false
  }
  ctx.credentialStore.deleteAuthCredential(row.id, 'removed')
  await rehomeSelection(ctx, row.id, provider)
  await syncSlotAfterRemoval(ctx, provider)
  return true
}

export {
  accountKeyOf,
  deleteAccount,
  findAccountRow,
  findStoredRow,
  listAccounts,
  markAccountGroundingIneligible,
  stillActive,
  toProviderAccount,
}
