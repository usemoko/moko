import type { Credential } from '@earendil-works/pi-ai'

import { stillActive } from './accounts.js'
import { resolveChatModel } from './catalog.js'
import { resolveSelection } from './selection.js'
import type { SessionContext, TurnPreparation } from './types.js'

// Swaps the credential into pi-ai's single slot for the next provider call.
async function swapIntoSlot(
  ctx: SessionContext,
  provider: string,
  credential: Credential,
): Promise<void> {
  // modify is pi's only write path; the slot is rewritten every turn so
  // pi-ai always sees the selected account's current credential.
  await ctx.slot.modify(provider, () => Promise.resolve(credential))
}

// Per-turn credential injection: resolves the active model selection,
// refreshes the selected account's OAuth credential when expired and swaps
// it into pi-ai's single slot. Ready preparations include the resolved
// chat Model only after positive catalog membership.
async function prepareTurn(ctx: SessionContext): Promise<TurnPreparation> {
  const resolved = await resolveSelection(ctx)
  if (resolved.status === 'catalog-unavailable') {
    return { status: 'catalog-unavailable' }
  }
  if (resolved.status === 'none') {
    return ctx.credentialStore.listAuthCredentials().length === 0
      ? { status: 'no-account' }
      : { status: 'no-selection' }
  }
  const { value } = resolved
  if (!value.membershipConfirmed) {
    return { status: 'catalog-unavailable' }
  }
  try {
    // Re-read the row: resolveSelection may already have refreshed OAuth for
    // a SIWC catalog check, and the snapshot on `value` can be stale.
    const row = ctx.credentialStore
      .listAuthCredentials(value.row.provider)
      .find((candidate) => candidate.id === value.row.id)
    if (!row) {
      return ctx.credentialStore.listAuthCredentials().length === 0
        ? { status: 'no-account' }
        : { status: 'no-selection' }
    }
    const refreshed = await ctx.refresher.refreshIfNeeded(row)
    await swapIntoSlot(ctx, row.provider, refreshed.credential as Credential)
    const model = resolveChatModel(ctx, row, value.selection.model)
    if (!model) {
      return ctx.credentialStore.listAuthCredentials().length === 0
        ? { status: 'no-account' }
        : { status: 'no-selection' }
    }
    return {
      status: 'ready',
      credential: refreshed.credential as Credential,
      selection: value.selection,
      accountRowId: row.id,
      model,
    }
  } catch (error) {
    // A definitive failure soft-disables the row (reported through
    // reLoginAccounts) and the turn cannot run on a dead credential;
    // transient failures propagate to the caller.
    if (!stillActive(ctx, value.row)) {
      return ctx.credentialStore.listAuthCredentials().length === 0
        ? { status: 'no-account' }
        : { status: 'no-selection' }
    }
    throw error
  }
}

// Force a refresh-token rotation now, persist it through the credential
// store, and swap it into pi-ai's slot (the mid-chat 401 recovery primitive).
async function forceRefresh(ctx: SessionContext, accountRowId: number): Promise<Credential> {
  const refreshed = await ctx.refresher.refreshById(accountRowId)
  await swapIntoSlot(ctx, refreshed.provider, refreshed.credential as Credential)
  return refreshed.credential as Credential
}

export { forceRefresh, prepareTurn, swapIntoSlot }
