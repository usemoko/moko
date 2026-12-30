import { createModels } from '@earendil-works/pi-ai'
import type { Credential, Models } from '@earendil-works/pi-ai'

import { findAccountRow, stillActive } from './accounts.js'
import { resolveChatModel } from './catalog.js'
import { resolveSelection } from './selection.js'
import type { AccountTurnPreparation, SessionContext, TurnPreparation } from './types.js'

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
    if (!stillActive(ctx, value.row)) {
      return ctx.credentialStore.listAuthCredentials().length === 0
        ? { status: 'no-account' }
        : { status: 'no-selection' }
    }
    throw error
  }
}

async function prepareAccountTurn(
  ctx: SessionContext,
  provider: string,
  account: string,
  modelId: string,
): Promise<AccountTurnPreparation> {
  const row = findAccountRow(ctx, provider, account)
  if (row === undefined) return { status: 'unavailable' }
  const refreshed = await ctx.refresher.refreshIfNeeded(row)
  const model = resolveChatModel(ctx, row, modelId) ?? ctx.models.getModels(provider)[0]
  if (model === undefined) return { status: 'unavailable' }
  return { status: 'ready', credential: refreshed.credential as Credential, model }
}

async function forceRefresh(ctx: SessionContext, accountRowId: number): Promise<Credential> {
  const refreshed = await ctx.refresher.refreshById(accountRowId)
  return refreshed.credential as Credential
}

export { forceRefresh, modelsForCredential, prepareAccountTurn, prepareTurn, swapIntoSlot }
