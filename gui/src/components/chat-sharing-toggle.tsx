import { Alert, AlertDescription } from '@moko/ui/components/alert'
import { Button } from '@moko/ui/components/button'
import { Switch } from '@moko/ui/components/switch'
import { useCallback, useEffect, useId, useRef, useState } from 'react'

import type { ProviderAccount } from '../lib/agent-auth'
import { getChatSharing, setChatSharing } from '../lib/chat-sharing'
import { SettingsCard, SettingsRow } from './settings/settings-section'

const keyOf = (provider: string, account: string) => `${provider}:${account}`

const SHARING_COPY =
  'Let every connected account read your earlier chats in the same Project, including chats held with other accounts.'

function useChatSharing() {
  const [enabled, setEnabled] = useState<boolean>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    getChatSharing()
      .then((settings) => setEnabled(settings.enabled))
      .catch((error_: unknown) => setError(String(error_)))
  }, [])
  const set = useCallback(async (next: boolean) => {
    setError(undefined)
    try {
      setEnabled((await setChatSharing(next)).enabled)
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : String(error_))
    }
  }, [])
  return { enabled, error, set }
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

function ChatSharingSetting({
  enabled,
  onChange,
}: {
  enabled: boolean | undefined
  onChange: (enabled: boolean) => void
}) {
  const id = useId()
  return (
    <SettingsCard>
      <SettingsRow
        title="Share chats across accounts"
        htmlFor={id}
        description="Any account can read earlier chats in a Project, even ones held with another account. Text already sent can’t be recalled."
        control={
          enabled === undefined ? undefined : (
            <Switch
              id={id}
              aria-label="Share chats across accounts"
              checked={enabled}
              onCheckedChange={onChange}
            />
          )
        }
      />
    </SettingsCard>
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

export { ChatSharingPrompt, ChatSharingSetting, keyOf, useChatSharing, useNewAccounts }
