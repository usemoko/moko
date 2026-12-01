import type { StoredAuthCredential } from '@moko/agent-auth'
import type { ModelOption } from '@moko/agent-contract'

import { accountKeyOf, findAccountRow, stillActive } from './accounts.js'
import { defaultModelId, isSiwcRow, modelsForAccount, resolveChatModel } from './catalog.js'
import type { ActiveModelSelection, ResolvedSelection, SessionContext } from './types.js'

/** Outcome of one selection resolve (status + turn share this path). */
type SelectionResolve =
  | { status: 'resolved'; value: ResolvedSelection }
  /** SIWC catalog probe failed temporarily; account still active. */
  | { status: 'catalog-unavailable' }
  | { status: 'none' }

// The single-account default: that account plus its catalog default model.
// SIWC uses the account's official catalog (never chat-latest); other
// accounts use the provider's first static catalog model. Reuse a lookup
// only for the row whose catalog we loaded.
async function defaultSelection(
  ctx: SessionContext,
  cached?: { rowId: number; models: ModelOption[] },
): Promise<SelectionResolve> {
  const rows = ctx.credentialStore.listAuthCredentials()
  const [row] = rows
  if (rows.length !== 1 || row === undefined) {
    return { status: 'none' }
  }
  let loaded = cached?.rowId === row.id ? cached.models : undefined
  if (!loaded) {
    try {
      loaded = await modelsForAccount(ctx, row)
    } catch {
      // Sole SIWC account with a temporary catalog failure: chat must not
      // look like "pick a model"; status has nothing persisted to keep.
      return isSiwcRow(row) && stillActive(ctx, row)
        ? { status: 'catalog-unavailable' }
        : { status: 'none' }
    }
  }
  if (isSiwcRow(row) && !stillActive(ctx, row)) {
    return { status: 'none' }
  }
  const model = defaultModelId(row, loaded)
  if (!model) {
    return { status: 'none' }
  }
  return {
    status: 'resolved',
    value: {
      selection: { provider: row.provider, account: accountKeyOf(row), model },
      row,
      membershipConfirmed: true,
    },
  }
}

// Resolve a persisted SIWC selection with one catalog fetch. Transient
// failure keeps the selection when the account is still active (status) but
// marks membership unconfirmed (chat must not send). A successful list that
// drops the model hands the loaded catalog to the single-account default so
// this resolve does not fetch again.
async function resolvePersistedSiwc(
  ctx: SessionContext,
  row: StoredAuthCredential,
  modelId: string,
): Promise<SelectionResolve | { fallbackModels: ModelOption[] }> {
  try {
    const models = await modelsForAccount(ctx, row)
    if (!stillActive(ctx, row)) {
      return { status: 'none' }
    }
    if (models.some((model) => model.id === modelId)) {
      return {
        status: 'resolved',
        value: {
          selection: {
            provider: row.provider,
            account: accountKeyOf(row),
            model: modelId,
          },
          row,
          membershipConfirmed: true,
        },
      }
    }
    return { fallbackModels: models }
  } catch {
    if (!stillActive(ctx, row)) {
      return { status: 'none' }
    }
    return {
      status: 'resolved',
      value: {
        selection: {
          provider: row.provider,
          account: accountKeyOf(row),
          model: modelId,
        },
        row,
        membershipConfirmed: false,
      },
    }
  }
}

// The resolved active selection: the persisted triple while its account row
// is present and (for SIWC) either confirmed in the live catalog or kept
// unverified across a transient catalog failure; else the single-account
// default. One resolve never retries the same failed SIWC catalog lookup.
async function resolveSelection(ctx: SessionContext): Promise<SelectionResolve> {
  const persisted = ctx.credentialStore.getActiveSelection()
  if (persisted) {
    const row = ctx.credentialStore
      .listAuthCredentials(persisted.provider)
      .find((candidate) => candidate.id === persisted.rowId)
    if (row) {
      if (!isSiwcRow(row)) {
        if (resolveChatModel(ctx, row, persisted.model)) {
          return {
            status: 'resolved',
            value: {
              selection: {
                provider: row.provider,
                account: accountKeyOf(row),
                model: persisted.model,
              },
              row,
              membershipConfirmed: true,
            },
          }
        }
      } else {
        const result = await resolvePersistedSiwc(ctx, row, persisted.model)
        if ('fallbackModels' in result) {
          return defaultSelection(ctx, { rowId: row.id, models: result.fallbackModels })
        }
        if (result.status !== 'none') {
          return result
        }
        // Account left during a failed lookup: try other accounts only.
        return defaultSelection(ctx)
      }
    }
  }
  return defaultSelection(ctx)
}

// The resolved active model selection, public triple only. May still return a
// persisted SIWC selection whose catalog membership could not be verified.
async function getActiveSelection(ctx: SessionContext): Promise<ActiveModelSelection | undefined> {
  const resolved = await resolveSelection(ctx)
  return resolved.status === 'resolved' ? resolved.value.selection : undefined
}

// Validate and persist the active model selection against the account's catalog.
async function setActiveSelection(
  ctx: SessionContext,
  selection: ActiveModelSelection,
): Promise<void> {
  const row = findAccountRow(ctx, selection.provider, selection.account)
  if (!row) {
    return Promise.reject(new Error(`Unknown ${selection.provider} account: ${selection.account}`))
  }
  if (isSiwcRow(row)) {
    const models = await modelsForAccount(ctx, row)
    if (!stillActive(ctx, row)) {
      throw new Error(`Unknown ${selection.provider} account: ${selection.account}`)
    }
    if (!models.some((model) => model.id === selection.model)) {
      return Promise.reject(new Error(`Unknown ${selection.provider} model: ${selection.model}`))
    }
  } else if (!resolveChatModel(ctx, row, selection.model)) {
    return Promise.reject(new Error(`Unknown ${selection.provider} model: ${selection.model}`))
  }
  ctx.credentialStore.setActiveSelection({
    provider: selection.provider,
    rowId: row.id,
    model: selection.model,
  })
}

export { getActiveSelection, resolveSelection, setActiveSelection }
