import { setActiveSelection } from '../agent-auth/selection'
import type {
  ActiveModelSelection,
  AgentAuthState,
  ModelOption,
  ProviderAccount,
  ProviderModels,
} from '../agent-auth/state'

const CHAT_LATEST = 'chat-latest'

const OPENAI = 'openai'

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

function retainedModelOnAccountSwitch(
  previous: string | undefined,
  models: ModelOption[],
): string | undefined {
  if (!previous || previous === CHAT_LATEST) {
    return undefined
  }
  return models.some((candidate) => candidate.id === previous) ? previous : undefined
}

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

function selectionForModel(selection: ActiveModelSelection, model: string): ActiveModelSelection {
  return { ...selection, model }
}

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
