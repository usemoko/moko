import type { Credential } from '@earendil-works/pi-ai'
import { credentialAccountKey } from '@moko/agent-auth'
import type { AuthCredential, AuthCredentialStore, StoredAuthCredential } from '@moko/agent-auth'

import { isGroundingEligible } from '../grounding/policy.js'
import { defaultModelId, modelsForAccount } from './catalog.js'
import { swapIntoSlot } from './turn.js'
import type { ProviderAccount, SessionContext } from './types.js'

/**
 * The public account key: the credential's identity key (`email:…|org:…`),
 * a one-way fingerprint for an API key, or the credential type for
 * identity-less accounts. Stable across restarts and secret-free — safe to
 * expose to the gui (spec #21: no credential-store row id, API key, or
 * token expiry crosses the seam).
 *
 * @param {StoredAuthCredential} row - the stored account row.
 * @returns {string} the public account key.
 */
function accountKeyOf(row: StoredAuthCredential): string {
  return credentialAccountKey(row.provider, row.credential)
}

/**
 * Marks one account unable to receive Project-source excerpts after a
 * terminal SIWC subscription-sharing rejection. Chat and login stay up;
 * selection is unchanged. Later `/auth/status` reports
 * `groundingEligible: false` for this account, including after store reopen.
 *
 * @param {AuthCredentialStore} store - credential store
 * @param {string} provider - provider id
 * @param {string} account - public account key
 * @returns {void}
 */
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

// The active account row for a public account key.
function findAccountRow(
  ctx: SessionContext,
  provider: string,
  account: string,
): StoredAuthCredential | undefined {
  return ctx.credentialStore
    .listAuthCredentials(provider)
    .find((row) => accountKeyOf(row) === account)
}

// The stored row for a freshly upserted credential: matched by public key,
// so an in-place replacement lands on the updated row, not a stale sibling.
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

// Whether the row is still active after a failed refresh: a definitive
// failure soft-disables it, transient failures leave it active.
function stillActive(ctx: SessionContext, row: StoredAuthCredential): boolean {
  return ctx.credentialStore
    .listAuthCredentials(row.provider)
    .some((candidate) => candidate.id === row.id)
}

// The fallback account when the selected one disappears: a remaining row of
// the same provider when one exists, else the first remaining row — with
// that account's catalog default (SIWC official catalog; else static first).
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

// Active (not disabled) provider accounts, secret-free.
function listAccounts(ctx: SessionContext): Promise<ProviderAccount[]> {
  return Promise.resolve(
    ctx.credentialStore
      .listAuthCredentials()
      .map((row) => toProviderAccount(row, ctx.credentialStore)),
  )
}

// Re-homes the active model selection after an account removal: re-pointed
// at a sensible remaining account when the selection pointed at the removed
// row, or when none was persisted — with several accounts the
// single-account default does not resolve, so deleting one would otherwise
// strand the chat on a null selection while accounts remain — and cleared
// when no remaining account can take it.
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

// After an account removal: drops pi-ai's slot copy for the provider when
// no rows remain, else swaps the first remaining row's credential in.
async function syncSlotAfterRemoval(ctx: SessionContext, provider: string): Promise<void> {
  const [first] = ctx.credentialStore.listAuthCredentials(provider)
  await (first
    ? swapIntoSlot(ctx, provider, first.credential as Credential)
    : ctx.models.logout(provider))
}

/**
 * Removes one provider account: soft-deletes its row, re-homes the active
 * model selection to a sensible remaining account when it pointed at the
 * removed row (cleared when none remain, so the chat signs out cleanly
 * instead of stranding on a dead selection), and drops pi-ai's slot copy
 * for the provider when no rows remain.
 *
 * @param {SessionContext} ctx - the shared session state.
 * @param {string} provider - the provider id.
 * @param {string} account - the account's public key.
 * @returns {Promise<boolean>} false when no such active account exists.
 */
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
