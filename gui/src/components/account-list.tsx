import { Alert, AlertDescription } from '@moko/ui/components/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@moko/ui/components/alert-dialog'
import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@moko/ui/components/item'
import { useState } from 'react'

import type { ProviderAccount, ReLoginAccount } from '../lib/agent-auth'
import { accountLabel, PROVIDER_LABELS, signOutAgent, startAgentLogin } from '../lib/agent-auth'
import { AccountActions } from './account-actions'
import {
  ChatSharingPrompt,
  ChatSharingSwitch,
  keyOf,
  useChatSharing,
  useNewAccounts,
} from './chat-sharing-toggle'
import { ProviderList } from './provider-list'
import { SettingsSection } from './settings/settings-section'
import { useAgentAuthSnapshot } from './use-agent-auth/snapshot'

function ReLoginRow({ entry, busy }: { entry: ReLoginAccount; busy: boolean }) {
  const { provider, email, orgName } = entry
  const label = PROVIDER_LABELS[provider] ?? provider
  const identity = [email, orgName].filter(Boolean).join(' · ')
  return (
    <Item variant="outline">
      <ItemContent>
        <ItemTitle className="text-ui">{identity ? `${label} (${identity})` : label}</ItemTitle>
        <ItemDescription className="text-meta">Subscription</ItemDescription>
      </ItemContent>
      <Badge variant="outline" className="border-warning/50 bg-warning/10">
        Needs sign-in
      </Badge>
      <ItemActions>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => void startAgentLogin(provider, 'oauth')}
        >
          Reconnect
        </Button>
      </ItemActions>
    </Item>
  )
}

interface AccountRowProps {
  account: ProviderAccount
  selected: boolean
  sharing: boolean | undefined
  onSharingChange: (enabled: boolean) => void
}

function AccountRow({ account, selected, sharing, onSharingChange }: AccountRowProps) {
  const title = accountLabel(account)
  return (
    <Item variant="outline" className="flex-wrap">
      <ItemContent>
        <ItemTitle className="text-ui">
          {PROVIDER_LABELS[account.provider] ?? account.provider} {title}
        </ItemTitle>
        <ItemDescription className="text-meta">
          {account.type === 'oauth' ? 'Subscription' : 'API key'}
        </ItemDescription>
      </ItemContent>
      {selected ? <Badge variant="secondary">Selected</Badge> : undefined}
      {sharing === undefined ? undefined : (
        <ChatSharingSwitch enabled={sharing} onChange={onSharingChange} />
      )}
      <ItemActions>
        <AccountActions account={account} title={title} />
      </ItemActions>
    </Item>
  )
}

function SignOutAll() {
  const [error, setError] = useState<string>()
  const confirm = async () => {
    setError(undefined)
    try {
      await signOutAgent()
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : String(error_))
    }
  }
  return (
    <div className="flex flex-col gap-2">
      <AlertDialog>
        <AlertDialogTrigger
          render={
            <Button type="button" variant="ghost" className="w-fit text-destructive">
              Sign out of all accounts
            </Button>
          }
        />
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sign out of all accounts?</AlertDialogTitle>
            <AlertDialogDescription>
              You&apos;ll need to connect an account again to chat.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void confirm()}>
              Sign out
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : undefined}
    </div>
  )
}

export function AccountList() {
  const auth = useAgentAuthSnapshot()
  const sharing = useChatSharing()
  const fresh = useNewAccounts(auth.accounts)
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set())
  const answer = (key: string) => setAnswered((previous) => new Set([...previous, key]))
  return (
    <div className="flex flex-col gap-8">
      <SettingsSection
        title="Connected accounts"
        description="Moko sends your turns to the selected account."
      >
        <ItemGroup className="gap-2">
          {auth.reLogin.map((entry) => (
            <ReLoginRow
              key={`relogin:${entry.provider}:${entry.email ?? ''}:${entry.orgName ?? ''}`}
              entry={entry}
              busy={auth.login !== undefined}
            />
          ))}
          {auth.accounts.map((account) => {
            const key = keyOf(account.provider, account.key)
            const enabled = sharing.shared?.has(key)
            return (
              <div key={key} className="flex flex-col gap-2">
                <AccountRow
                  account={account}
                  selected={
                    auth.selection?.provider === account.provider &&
                    auth.selection.account === account.key
                  }
                  sharing={enabled}
                  onSharingChange={(next) => void sharing.set(account, next)}
                />
                {fresh.has(key) && !answered.has(key) && enabled === false ? (
                  <ChatSharingPrompt
                    onAllow={() => {
                      answer(key)
                      void sharing.set(account, true)
                    }}
                    onDismiss={() => answer(key)}
                  />
                ) : undefined}
              </div>
            )
          })}
        </ItemGroup>
      </SettingsSection>
      {sharing.error ? (
        <Alert variant="destructive">
          <AlertDescription>{sharing.error}</AlertDescription>
        </Alert>
      ) : undefined}
      <SettingsSection title="Connect another account">
        <ProviderList />
      </SettingsSection>
      <SignOutAll />
    </div>
  )
}
