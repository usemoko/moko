import type { AgentAuthState, ModelOption, ProviderAccount } from '../lib/agent-auth'
import { accountLabel, PROVIDER_LABELS } from '../lib/agent-auth'
import {
  applySelection,
  selectionForAccount,
  selectionForModel,
  selectionForProvider,
} from '../lib/picker/selection'

/**
 * The provider → account → model cascade selects of the active model
 * picker (spec #21, ticket #26). Each select computes the next selection
 * triple and applies it through the sidecar; rejections surface via
 * `onError` and leave the confirmed triple (and the selects' values)
 * unchanged.
 */

interface PickerSelectsProps {
  auth: AgentAuthState
  onError: (message: string) => void
}

// The provider select: the catalog's providers, or a placeholder option
// while none are configured.
function ProviderSelect({
  providers,
  provider,
  onChange,
}: {
  providers: string[]
  provider: string
  onChange: (provider: string) => void
}) {
  return (
    <label>
      Provider{' '}
      <select
        aria-label="Provider"
        value={provider}
        disabled={providers.length === 0}
        onChange={(event) => onChange(event.target.value)}
      >
        {provider === '' ? <option value="">…</option> : undefined}
        {providers.map((id) => (
          <option key={id} value={id}>
            {PROVIDER_LABELS[id] ?? id}
          </option>
        ))}
      </select>
    </label>
  )
}

// The account select: the chosen provider's signed-in accounts.
function AccountSelect({
  accounts,
  account,
  onChange,
}: {
  accounts: ProviderAccount[]
  account: string
  onChange: (key: string) => void
}) {
  return (
    <label>
      Account{' '}
      <select
        aria-label="Account"
        value={account}
        disabled={accounts.length === 0}
        onChange={(event) => onChange(event.target.value)}
      >
        {account ? undefined : <option value="">…</option>}
        {accounts.map((candidate) => (
          <option key={candidate.key} value={candidate.key}>
            {accountLabel(candidate)}
          </option>
        ))}
      </select>
    </label>
  )
}

// The model select: the chosen provider's catalog models.
function ModelSelect({
  models,
  model,
  onChange,
}: {
  models: ModelOption[]
  model: string
  onChange: (model: string) => void
}) {
  return (
    <label>
      Model{' '}
      <select
        aria-label="Model"
        value={model}
        disabled={models.length === 0}
        onChange={(event) => onChange(event.target.value)}
      >
        {model ? undefined : <option value="">…</option>}
        {models.map((candidate) => (
          <option key={candidate.id} value={candidate.id}>
            {candidate.name}
          </option>
        ))}
      </select>
    </label>
  )
}

/**
 * Renders the provider → account → model selects for the current auth
 * state snapshot.
 *
 * @param {object} props - the selects' props.
 * @param {AgentAuthState} props.auth - the current auth state snapshot.
 * @param {(message: string) => void} props.onError - receives '' when an
 *   apply succeeds, the sidecar's rejection message otherwise.
 * @returns {React.JSX.Element} the three selects.
 */
function PickerSelects({ auth, onError }: PickerSelectsProps) {
  const selection = auth.selection ?? undefined
  const providers = (auth.models ?? []).map((entry) => entry.provider)
  const provider = selection?.provider ?? providers[0] ?? ''
  const accounts = auth.accounts.filter((account) => account.provider === provider)
  const models = (auth.models ?? []).find((entry) => entry.provider === provider)?.models ?? []

  const chooseProvider = (nextProvider: string): void => {
    void applySelection(selectionForProvider(auth, nextProvider), onError)
  }

  const chooseAccount = (key: string): void => {
    const next = selection ? selectionForAccount(selection, models, key) : undefined
    void applySelection(next, onError)
  }

  const chooseModel = (model: string): void => {
    const next = selection ? selectionForModel(selection, model) : undefined
    void applySelection(next, onError)
  }

  return (
    <>
      <ProviderSelect providers={providers} provider={provider} onChange={chooseProvider} />
      <AccountSelect
        accounts={accounts}
        account={selection?.account ?? ''}
        onChange={chooseAccount}
      />
      <ModelSelect models={models} model={selection?.model ?? ''} onChange={chooseModel} />
    </>
  )
}

export { PickerSelects }
