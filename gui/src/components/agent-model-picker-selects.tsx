import { useEffect, useState } from 'react'

import type { AgentAuthState, ModelOption, ProviderAccount } from '../lib/agent-auth'
import { accountLabel, PROVIDER_LABELS } from '../lib/agent-auth'
import {
  applySelection,
  modelsForAccount,
  selectionForAccount,
  selectionForModel,
  selectionForProvider,
  uniqueProviders,
} from '../lib/picker/selection'

/**
 * The provider → account → model cascade selects of the active model
 * picker (spec #21, tickets #26/#100). Each select computes the next selection
 * triple and applies it through the sidecar; rejections surface via
 * `onError` and leave the confirmed triple (and the selects' values)
 * unchanged.
 *
 * OAuth accounts bind only to account-scoped catalog rows; API-key accounts
 * use provider-wide static rows. When a cascade move has no default model
 * (SIWC empty or only `chat-latest`), a local unconfirmed provider/account
 * draft keeps the model select usable for an explicit pick.
 */

interface PickerSelectsProps {
  auth: AgentAuthState
  onError: (message: string) => void
}

/** Unconfirmed provider/account while the model default cannot resolve. */
interface PickerDraft {
  provider: string
  account: string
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

// The model select: the chosen account's catalog models.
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
  const [draft, setDraft] = useState<PickerDraft | null>(null)

  // Drop the draft once the sidecar confirms the same provider/account.
  useEffect(() => {
    if (draft && selection?.provider === draft.provider && selection.account === draft.account) {
      setDraft(null)
    }
  }, [draft, selection])

  const providers = uniqueProviders(auth.models)
  const provider = draft?.provider ?? selection?.provider ?? providers[0] ?? ''
  const accounts = auth.accounts.filter((account) => account.provider === provider)
  const accountKey = draft?.account ?? selection?.account ?? accounts[0]?.key ?? ''
  const account = accounts.find((candidate) => candidate.key === accountKey)
  const models = modelsForAccount(auth.models, provider, account)
  // While a draft is open, the model is unconfirmed (empty) so the learner
  // must pick explicitly — including singleton `chat-latest` on SIWC.
  const modelValue = draft ? '' : (selection?.model ?? '')

  const chooseProvider = (nextProvider: string): void => {
    const next = selectionForProvider(auth, nextProvider)
    if (next) {
      setDraft(null)
      void applySelection(next, onError)
      return
    }
    const first = auth.accounts.find((candidate) => candidate.provider === nextProvider)
    if (first) {
      setDraft({ provider: nextProvider, account: first.key })
    }
  }

  const chooseAccount = (key: string): void => {
    const nextAccount = accounts.find((candidate) => candidate.key === key)
    if (!nextAccount) {
      return
    }
    const nextModels = modelsForAccount(auth.models, provider, nextAccount)
    const next = selectionForAccount(selection, provider, nextModels, nextAccount)
    if (next) {
      setDraft(null)
      void applySelection(next, onError)
      return
    }
    // No default (e.g. SIWC only lists chat-latest): keep provider/account
    // unconfirmed so the model select can still take an explicit pick.
    setDraft({ provider, account: key })
  }

  const chooseModel = (model: string): void => {
    if (selection && !draft) {
      void applySelection(selectionForModel(selection, model), onError)
      return
    }
    const providerId = draft?.provider ?? selection?.provider ?? provider
    const accountId = draft?.account ?? selection?.account ?? accountKey
    if (!providerId || !accountId) {
      return
    }
    void applySelection({ provider: providerId, account: accountId, model }, onError)
  }

  return (
    <>
      <ProviderSelect providers={providers} provider={provider} onChange={chooseProvider} />
      <AccountSelect accounts={accounts} account={accountKey} onChange={chooseAccount} />
      <ModelSelect models={models} model={modelValue} onChange={chooseModel} />
    </>
  )
}

export { PickerSelects }
