import { Alert, AlertDescription } from '@moko/ui/components/alert'
import { Button } from '@moko/ui/components/button'
import { Field, FieldLabel } from '@moko/ui/components/field'
import { Switch } from '@moko/ui/components/switch'
import { useCallback, useEffect, useId, useRef, useState } from 'react'

import type { ProviderAccount } from '../lib/agent-auth'
import { getChatSharing, setChatSharing } from '../lib/chat-sharing'

type Shared = ReadonlySet<string>

const keyOf = (provider: string, account: string) => `${provider}:${account}`

const SHARING_COPY =
  'Let this account read your earlier chats in the same Project, including chats held with other accounts.'

function useChatSharing() {
  const [shared, setShared] = useState<Shared>()
  const [error, setError] = useState<string>()
  const apply = (settings: { accounts: { provider: string; account: string }[] }) =>
    setShared(new Set(settings.accounts.map((entry) => keyOf(entry.provider, entry.account))))
  useEffect(() => {
    getChatSharing()
      .then(apply)
      .catch((error_: unknown) => setError(String(error_)))
  }, [])
  const set = useCallback(async (account: ProviderAccount, enabled: boolean) => {
    setError(undefined)
    try {
      apply(await setChatSharing(account.provider, account.key, enabled))
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : String(error_))
    }
  }, [])
  return { shared, error, set }
}

function useNewAccounts(accounts: readonly ProviderAccount[]): ReadonlySet<string> {
  const known = useRef<Set<string>>(undefined)
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    const keys = accounts.map((account) => keyOf(account.provider, account.key))
    if (known.current === undefined) {
      known.current = new Set(keys)
      return
    }
    const added = keys.filter((key) => !known.current!.has(key))
    for (const key of keys) known.current.add(key)
    if (added.length > 0) setFresh((previous) => new Set([...previous, ...added]))
  }, [accounts])
  return fresh
}

function ChatSharingSwitch({
  enabled,
  onChange,
}: {
  enabled: boolean
  onChange: (enabled: boolean) => void
}) {
  const id = useId()
  return (
    <Field orientation="horizontal" className="w-auto">
      <Switch
        id={id}
        aria-label="Share chats across accounts"
        checked={enabled}
        onCheckedChange={onChange}
      />
      <FieldLabel htmlFor={id} className="text-meta" title={SHARING_COPY}>
        Reads other accounts&apos; chats
      </FieldLabel>
    </Field>
  )
}

function ChatSharingPrompt({ onAllow, onDismiss }: { onAllow: () => void; onDismiss: () => void }) {
  return (
    <Alert>
      <AlertDescription className="flex flex-col gap-2">
        <span>
          {SHARING_COPY} Text already sent can&apos;t be recalled; you can turn this off here
          anytime.
        </span>
        <span className="flex gap-2">
          <Button type="button" size="sm" onClick={onAllow}>
            Allow
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onDismiss}>
            Not now
          </Button>
        </span>
      </AlertDescription>
    </Alert>
  )
}

export { ChatSharingPrompt, ChatSharingSwitch, keyOf, SHARING_COPY, useChatSharing, useNewAccounts }
