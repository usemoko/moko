import { createModels } from '@earendil-works/pi-ai'
import type { Credential, Models } from '@earendil-works/pi-ai'

import { stillActive } from './accounts.js'
import { resolveChatModel } from './catalog.js'
import { resolveSelection } from './selection.js'
import type { SessionContext, TurnPreparation } from './types.js'

function modelsForCredential(models: Models, provider: string, credential: Credential): Models {
  const scoped = createModels({
    credentials: {
      read: async (id) => (id === provider ? credential : undefined),
      list: async () => [],
      modify: async (id) => (id === provider ? credential : undefined),
      delete: async () => {
        throw new Error('Cannot delete a turn credential')
      },
    },
  })
  for (const registered of models.getProviders()) {
    scoped.setProvider(registered)
  }
  return scoped
}

async function swapIntoSlot(
  ctx: SessionContext,
  provider: string,
  credential: Credential,
): Promise<void> {
  await ctx.slot.modify(provider, () => Promise.resolve(credential))
}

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

async function forceRefresh(ctx: SessionContext, accountRowId: number): Promise<Credential> {
  const refreshed = await ctx.refresher.refreshById(accountRowId)
  return refreshed.credential as Credential
}

export { forceRefresh, modelsForCredential, prepareTurn, swapIntoSlot }
