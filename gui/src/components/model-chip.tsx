import { Button } from '@moko/ui/components/button'
import { Popover, PopoverContent, PopoverTrigger } from '@moko/ui/components/popover'
import { Check, ChevronDown } from 'lucide-react'
import { useEffect, useState } from 'react'

import { accountLabel, PROVIDER_LABELS, refreshAgentModels } from '../lib/agent-auth'
import type { ActiveModelSelection, AgentAuthState, ProviderAccount } from '../lib/agent-auth'
import { applySelection, modelsForAccount } from '../lib/picker/selection'
import { useAgentAuthSnapshot } from './use-agent-auth/snapshot'

function currentLabel(auth: AgentAuthState): string {
  const selection = auth.selection ?? undefined
  if (!selection) {
    return 'Choose model'
  }
  const account = auth.accounts.find((candidate) => candidate.key === selection.account)
  const model = modelsForAccount(auth.models, selection.provider, account).find(
    (candidate) => candidate.id === selection.model,
  )
  return model?.name ?? selection.model
}

function AccountModels({
  auth,
  account,
  onChoose,
}: {
  auth: AgentAuthState
  account: ProviderAccount
  onChoose: (selection: ActiveModelSelection) => void
}) {
  const selection = auth.selection ?? undefined
  return (
    <div className="flex flex-col">
      <span className="text-meta">{accountLabel(account)}</span>
      {modelsForAccount(auth.models, account.provider, account).map((model) => {
        const checked =
          selection?.provider === account.provider &&
          selection.account === account.key &&
          selection.model === model.id
        const handleClick = (): void =>
          onChoose({ provider: account.provider, account: account.key, model: model.id })
        return (
          <button
            key={model.id}
            type="button"
            role="menuitemradio"
            aria-checked={checked}
            className="flex items-center gap-2 rounded-md px-2 py-1 text-start text-ui hover:bg-muted"
            onClick={handleClick}
          >
            <span className="flex-1">{model.name}</span>
            {checked && <Check size={16} strokeWidth={1.5} aria-hidden="true" />}
          </button>
        )
      })}
    </div>
  )
}

function ModelList({
  auth,
  onChoose,
}: {
  auth: AgentAuthState
  onChoose: (selection: ActiveModelSelection) => void
}) {
  const providers = [...new Set(auth.accounts.map((account) => account.provider))]
  return (
    <>
      <p className="text-overline">Applies to all chats</p>
      {providers.map((provider) => (
        <div key={provider} className="flex flex-col gap-1">
          <span className="text-meta">{PROVIDER_LABELS[provider] ?? provider}</span>
          {auth.accounts
            .filter((account) => account.provider === provider)
            .map((account) => (
              <AccountModels key={account.key} auth={auth} account={account} onChoose={onChoose} />
            ))}
        </div>
      ))}
    </>
  )
}

export function ModelChip() {
  const auth = useAgentAuthSnapshot()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (open) {
      void refreshAgentModels()
    }
  }, [open])

  if (auth.status !== 'logged-in') {
    return
  }

  const label = currentLabel(auth)
  const handleChoose = (selection: ActiveModelSelection): void => {
    setOpen(false)
    void applySelection(selection, () => {})
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="ghost" size="sm" aria-label={`Model: ${label}`} />}>
        <span className="text-ui">{label}</span>
        <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="start">
        <ModelList auth={auth} onChoose={handleChoose} />
      </PopoverContent>
    </Popover>
  )
}
