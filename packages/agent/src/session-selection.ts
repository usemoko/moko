import { accountKeyOf, findAccountRow } from './session-accounts.js'
import type { ActiveModelSelection, ResolvedSelection, SessionContext } from './session-types.js'

// The single-account default: that account plus the provider's first catalog
// model. Undefined unless exactly one account is configured.
function defaultSelection(ctx: SessionContext): ResolvedSelection | undefined {
  const rows = ctx.credentialStore.listAuthCredentials()
  const [row] = rows
  if (rows.length !== 1 || row === undefined) {
    return
  }
  const [model] = ctx.models.getModels(row.provider)
  if (!model) {
    return
  }
  return {
    selection: { provider: row.provider, account: accountKeyOf(row), model: model.id },
    row,
  }
}

// The resolved active selection: the persisted triple while its account row
// and model are still valid, else the single-account default.
function resolveSelection(ctx: SessionContext): ResolvedSelection | undefined {
  const persisted = ctx.credentialStore.getActiveSelection()
  if (persisted) {
    const row = ctx.credentialStore
      .listAuthCredentials(persisted.provider)
      .find((candidate) => candidate.id === persisted.accountId)
    if (row && ctx.models.getModel(persisted.provider, persisted.model)) {
      return {
        selection: {
          provider: persisted.provider,
          account: accountKeyOf(row),
          model: persisted.model,
        },
        row,
      }
    }
  }
  return defaultSelection(ctx)
}

// The resolved active model selection, public triple only.
function getActiveSelection(ctx: SessionContext): Promise<ActiveModelSelection | undefined> {
  return Promise.resolve(resolveSelection(ctx)?.selection)
}

// Validate and persist the active model selection.
function setActiveSelection(ctx: SessionContext, selection: ActiveModelSelection): Promise<void> {
  const row = findAccountRow(ctx, selection.provider, selection.account)
  if (!row) {
    return Promise.reject(new Error(`Unknown ${selection.provider} account: ${selection.account}`))
  }
  if (!ctx.models.getModel(selection.provider, selection.model)) {
    return Promise.reject(new Error(`Unknown ${selection.provider} model: ${selection.model}`))
  }
  ctx.credentialStore.setActiveSelection({
    provider: selection.provider,
    accountId: row.id,
    model: selection.model,
  })
  return Promise.resolve()
}

export { getActiveSelection, resolveSelection, setActiveSelection }
