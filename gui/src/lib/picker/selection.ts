import { setActiveSelection } from '../agent-auth/selection'
import type {
  ActiveModelSelection,
  AgentAuthState,
  ModelOption,
  ProviderAccount,
  ProviderModels,
} from '../agent-auth/state'

/**
 * Picker selection moves (spec #21, tickets #26/#100): pure helpers computing
 * the next (provider, account, model) triple for each cascade select, plus the
 * apply path that posts it to the sidecar. The sidecar owns the selection;
 * the gui only mirrors the confirmed value into its state.
 *
 * Sign in with ChatGPT (openai OAuth) uses only its account-scoped catalog
 * row (never the provider-wide static list). Every other account — including
 * Claude/Codex/Kimi OAuth — uses the provider-wide row. SIWC never
 * auto-defaults to `chat-latest`; account switches never auto-retain it.
 */

const CHAT_LATEST = 'chat-latest'

/** pi-ai / contract id for the official OpenAI API (API key and SIWC). */
const OPENAI = 'openai'

/**
 * Unique provider ids in catalog order (first occurrence wins). Account-scoped
 * and provider-wide rows for the same provider collapse to one option.
 *
 * @param {ProviderModels[] | undefined} catalog - /auth/models providers.
 * @returns {string[]} distinct provider ids.
 */
function uniqueProviders(catalog: ProviderModels[] | undefined): string[] {
  const seen = new Set<string>()
  const providers: string[] = []
  for (const entry of catalog ?? []) {
    if (seen.has(entry.provider)) {
      continue
    }
    seen.add(entry.provider)
    providers.push(entry.provider)
  }
  return providers
}

/**
 * Models for one account. SIWC (provider=openai and type=oauth) → exact
 * account-scoped entry only (empty when the sidecar omitted it, e.g. failed
 * /v1/models — never the provider-wide static list). Every other account —
 * Claude/Codex/Kimi OAuth included — → provider-wide entry only.
 *
 * @param {ProviderModels[] | undefined} catalog - /auth/models providers.
 * @param {string} provider - provider id.
 * @param {ProviderAccount | undefined} account - the chosen account row.
 * @returns {ModelOption[]} the models list (possibly empty).
 */
function modelsForAccount(
  catalog: ProviderModels[] | undefined,
  provider: string,
  account: ProviderAccount | undefined,
): ModelOption[] {
  if (!account) {
    return []
  }
  const entries = (catalog ?? []).filter((entry) => entry.provider === provider)
  if (provider === OPENAI && account.type === 'oauth') {
    return entries.find((entry) => entry.account === account.key)?.models ?? []
  }
  return entries.find((entry) => entry.account === undefined)?.models ?? []
}

/**
 * Default model id for an account's catalog. SIWC skips `chat-latest` and
 * never falls back to it — even when it is the sole listing. Non-SIWC takes
 * the first catalog id (API-key static may default to `chat-latest`).
 *
 * @param {ModelOption[]} models - resolved models.
 * @param {string} provider - provider id (SIWC is openai + oauth only).
 * @param {ProviderAccount['type']} accountType - oauth vs api_key.
 * @returns {string | undefined} the default id, or undefined when none.
 */
function defaultModelId(
  models: ModelOption[],
  provider: string,
  accountType: ProviderAccount['type'],
): string | undefined {
  if (models.length === 0) {
    return undefined
  }
  if (provider === OPENAI && accountType === 'oauth') {
    return models.find((model) => model.id !== CHAT_LATEST)?.id
  }
  return models[0]?.id
}

/**
 * The next selection when switching provider: the provider's first account
 * and that account's default catalog model. Undefined when the account has
 * no default (e.g. SIWC catalog empty or only `chat-latest`) — the picker
 * keeps a local unconfirmed provider/account draft so the learner can still
 * pick a model explicitly.
 *
 * @param {AgentAuthState} auth - the current auth state (accounts + catalog).
 * @param {string} provider - the newly chosen provider.
 * @returns {ActiveModelSelection | undefined} the triple, or undefined when
 *   no default model resolves.
 */
function selectionForProvider(
  auth: AgentAuthState,
  provider: string,
): ActiveModelSelection | undefined {
  const account = auth.accounts.find((candidate) => candidate.provider === provider)
  if (!account) {
    return undefined
  }
  const models = modelsForAccount(auth.models, provider, account)
  const model = defaultModelId(models, provider, account.type)
  return model ? { provider, account: account.key, model } : undefined
}

/**
 * Whether a prior model may be retained when switching accounts. Non-
 * `chat-latest` ids that still appear in the new catalog are kept.
 * `chat-latest` is never auto-retained on an account switch (only an explicit
 * model pick on the target account may select it).
 *
 * @param {string | undefined} previous - the prior selection's model id.
 * @param {ModelOption[]} models - the target account's models.
 * @returns {string | undefined} the retained id, if any.
 */
function retainedModelOnAccountSwitch(
  previous: string | undefined,
  models: ModelOption[],
): string | undefined {
  if (!previous || previous === CHAT_LATEST) {
    return undefined
  }
  return models.some((candidate) => candidate.id === previous) ? previous : undefined
}

/**
 * The next selection when switching account. Retains a non-`chat-latest`
 * model still offered by the new account; otherwise the account's default.
 * Works from a null selection when `provider` is known. Returns undefined
 * when no default resolves (picker holds unconfirmed provider/account).
 *
 * @param {ActiveModelSelection | undefined} selection - the current selection.
 * @param {string} provider - provider id (used when selection is absent).
 * @param {ModelOption[]} models - the target account's catalog models.
 * @param {ProviderAccount} account - the newly chosen account.
 * @returns {ActiveModelSelection | undefined} the triple, or undefined when
 *   the catalog offers no default model.
 */
function selectionForAccount(
  selection: ActiveModelSelection | undefined,
  provider: string,
  models: ModelOption[],
  account: ProviderAccount,
): ActiveModelSelection | undefined {
  const retained = retainedModelOnAccountSwitch(selection?.model, models)
  const resolvedProvider = selection?.provider ?? provider
  const model = retained ?? defaultModelId(models, resolvedProvider, account.type)
  return model ? { provider: resolvedProvider, account: account.key, model } : undefined
}

/**
 * The next selection when switching model (always an explicit learner pick,
 * including `chat-latest` when listed).
 *
 * @param {ActiveModelSelection} selection - the current selection.
 * @param {string} model - the newly chosen model id.
 * @returns {ActiveModelSelection} the updated triple.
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

export {
  applySelection,
  CHAT_LATEST,
  defaultModelId,
  modelsForAccount,
  selectionForAccount,
  selectionForModel,
  selectionForProvider,
  uniqueProviders,
}
