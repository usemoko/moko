import { setActiveSelection } from '../agent-auth/selection'
import type { ActiveModelSelection, AgentAuthState, ModelOption } from '../agent-auth/state'

/**
 * Picker selection moves (spec #21, ticket #26): pure helpers computing the
 * next (provider, account, model) triple for each cascade select, plus the
 * apply path that posts it to the sidecar. The sidecar owns the selection;
 * the gui only mirrors the confirmed value into its state.
 */

/**
 * The next selection when switching provider: the provider's first account
 * and first catalog model.
 *
 * @param {AgentAuthState} auth - the current auth state (accounts + catalog).
 * @param {string} provider - the newly chosen provider.
 * @returns {ActiveModelSelection | undefined} the triple, or undefined when
 *   the provider has no account or no catalog entry.
 */
function selectionForProvider(
  auth: AgentAuthState,
  provider: string,
): ActiveModelSelection | undefined {
  const account = auth.accounts.find((candidate) => candidate.provider === provider)
  const model = (auth.models ?? []).find((entry) => entry.provider === provider)?.models[0]
  return account && model ? { provider, account: account.key, model: model.id } : undefined
}

/**
 * The next selection when switching account: the model is kept when the new
 * account's catalog still offers it, else the catalog's first model.
 *
 * @param {ActiveModelSelection} selection - the current selection.
 * @param {ModelOption[]} models - the current provider's catalog models.
 * @param {string} key - the newly chosen account's public key.
 * @returns {ActiveModelSelection | undefined} the triple, or undefined when
 *   the catalog offers no model.
 */
function selectionForAccount(
  selection: ActiveModelSelection,
  models: ModelOption[],
  key: string,
): ActiveModelSelection | undefined {
  const model = models.some((candidate) => candidate.id === selection.model)
    ? selection.model
    : (models[0]?.id ?? '')
  return model ? { ...selection, account: key, model } : undefined
}

/**
 * The next selection when switching model.
 *
 * @param {ActiveModelSelection} selection - the current selection.
 * @param {string} model - the newly chosen model id.
 * @returns {ActiveModelSelection} the triple.
 */
function selectionForModel(selection: ActiveModelSelection, model: string): ActiveModelSelection {
  return { ...selection, model }
}

/**
 * Applies a selection change through the sidecar, clearing any prior error
 * and reporting sidecar rejections to `onError`; an undefined triple (an
 * invalid cascade move) is ignored.
 *
 * @param {ActiveModelSelection | undefined} next - the triple to apply.
 * @param {(message: string) => void} onError - receives '' on a successful
 *   apply, the sidecar's rejection message otherwise.
 * @returns {Promise<void>}
 */
async function applySelection(
  next: ActiveModelSelection | undefined,
  onError: (message: string) => void,
): Promise<void> {
  if (!next) {
    return
  }
  try {
    await setActiveSelection(next)
    onError('')
  } catch (error_) {
    // The sidecar rejected the selection; the state (and the picker) keep
    // the previous triple.
    onError(error_ instanceof Error ? error_.message : String(error_))
  }
}

export { applySelection, selectionForAccount, selectionForModel, selectionForProvider }
