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

interface PickerSelectsProps {
  auth: AgentAuthState
  onError: (message: string) => void
}

interface PickerDraft {
  provider: string
  account: string
}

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

function PickerSelects({ auth, onError }: PickerSelectsProps) {
  const selection = auth.selection ?? undefined
  const [draft, setDraft] = useState<PickerDraft | null>(null)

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
