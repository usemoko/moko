import { useEffect, useReducer, useState } from 'react'

import type { ActiveModelSelection } from '../lib/agent-auth'
import {
  accountLabel,
  getAgentAuthState,
  PROVIDER_LABELS,
  refreshAgentModels,
  setActiveSelection,
  subscribeAgentAuth,
} from '../lib/agent-auth'

/**
 * Active model selection picker (spec #21, ticket #26): a provider →
 * account → model cascade over the sidecar's /auth/models catalog (only
 * providers with configured auth appear) and /auth/status accounts. Changes
 * go through /auth/selection; the sidecar applies them to the next chat
 * turn. The catalog refetches whenever the account set changes (login,
 * removal), so the picker always reflects the configured auth.
 */

/** The account keys, joined: a stable "account set changed" signal. */
function accountSetKeys(): string {
  return getAgentAuthState()
    .accounts.map((account) => account.key)
    .join('\n')
}

/**
 * Renders the provider → account → model selection cascade.
 *
 * @returns {React.JSX.Element} the picker.
 */
export function AgentModelPicker() {
  const [, bump] = useReducer((count: number) => count + 1, 0)
  useEffect(() => subscribeAgentAuth(bump), [])

  const [error, setError] = useState<string | undefined>(undefined)

  // The picker catalog follows the account set: refetch on every change.
  const accountKeys = accountSetKeys()
  useEffect(() => {
    void refreshAgentModels()
  }, [accountKeys])

  const auth = getAgentAuthState()
  const selection = auth.selection ?? null
  const providers = (auth.models ?? []).map((entry) => entry.provider)
  const provider = selection?.provider ?? providers[0] ?? ''
  const accounts = auth.accounts.filter((account) => account.provider === provider)
  const models = (auth.models ?? []).find((entry) => entry.provider === provider)?.models ?? []

  const apply = (next: ActiveModelSelection): void => {
    setError(undefined)
    void setActiveSelection(next).catch((cause: unknown) => {
      // The sidecar rejected the selection; the state (and the picker)
      // keep the previous triple.
      setError(cause instanceof Error ? cause.message : String(cause))
    })
  }

  const chooseProvider = (nextProvider: string): void => {
    const account = auth.accounts.find((candidate) => candidate.provider === nextProvider)
    const model = (auth.models ?? []).find((entry) => entry.provider === nextProvider)?.models[0]
    if (account && model) {
      apply({ provider: nextProvider, account: account.key, model: model.id })
    }
  }

  const chooseAccount = (key: string): void => {
    if (!selection) {
      return
    }
    const model = models.some((candidate) => candidate.id === selection.model)
      ? selection.model
      : (models[0]?.id ?? '')
    if (model) {
      apply({ ...selection, account: key, model })
    }
  }

  const chooseModel = (model: string): void => {
    if (selection) {
      apply({ ...selection, model })
    }
  }

  return (
    <section aria-label="Active model">
      <label>
        Provider{' '}
        <select
          aria-label="Provider"
          value={provider}
          disabled={providers.length === 0}
          onChange={(event) => chooseProvider(event.target.value)}
        >
          {provider === '' ? <option value="">…</option> : undefined}
          {providers.map((id) => (
            <option key={id} value={id}>
              {PROVIDER_LABELS[id] ?? id}
            </option>
          ))}
        </select>
      </label>
      <label>
        Account{' '}
        <select
          aria-label="Account"
          value={selection?.account ?? ''}
          disabled={accounts.length === 0}
          onChange={(event) => chooseAccount(event.target.value)}
        >
          {selection?.account ? undefined : <option value="">…</option>}
          {accounts.map((account) => (
            <option key={account.key} value={account.key}>
              {accountLabel(account)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Model{' '}
        <select
          aria-label="Model"
          value={selection?.model ?? ''}
          disabled={models.length === 0}
          onChange={(event) => chooseModel(event.target.value)}
        >
          {selection?.model ? undefined : <option value="">…</option>}
          {models.map((model) => (
            <option key={model.id} value={model.id}>
              {model.name}
            </option>
          ))}
        </select>
      </label>
      {error ? <p role="alert">{error}</p> : undefined}
    </section>
  )
}
