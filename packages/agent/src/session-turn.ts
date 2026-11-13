import type { Credential } from '@earendil-works/pi-ai'

import { stillActive } from './session-accounts.js'
import { resolveSelection } from './session-selection.js'
import type { SessionContext, TurnPreparation } from './session-types.js'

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
// it into pi-ai's single slot.
async function prepareTurn(ctx: SessionContext): Promise<TurnPreparation> {
  const resolved = resolveSelection(ctx)
  if (!resolved) {
    return ctx.credentialStore.listAuthCredentials().length === 0
      ? { status: 'no-account' }
      : { status: 'no-selection' }
  }
  try {
    const refreshed = await ctx.refresher.refreshIfNeeded(resolved.row)
    await swapIntoSlot(ctx, resolved.row.provider, refreshed.credential as Credential)
    return {
      status: 'ready',
      credential: refreshed.credential as Credential,
      selection: resolved.selection,
      accountRowId: resolved.row.id,
    }
  } catch (error) {
    // A definitive failure soft-disables the row (reported through
    // reLoginAccounts) and the turn cannot run on a dead credential;
    // transient failures propagate to the caller.
    if (!stillActive(ctx, resolved.row)) {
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
