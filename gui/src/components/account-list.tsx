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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@moko/ui/components/dropdown-menu'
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
import {
  accountLabel,
  PROVIDER_LABELS,
  removeAgentAccount,
  signOutAgent,
  startAgentLogin,
} from '../lib/agent-auth'
import { ProviderList } from './provider-list'
import { useAgentAuthSnapshot } from './use-agent-auth/snapshot'

function ReLoginRow({ entry }: { entry: ReLoginAccount }) {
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
          onClick={() => void startAgentLogin(provider, 'oauth')}
        >
          Reconnect
        </Button>
      </ItemActions>
    </Item>
  )
}

function AccountRow({ account, selected }: { account: ProviderAccount; selected: boolean }) {
  const title = accountLabel(account)
  return (
    <Item variant="outline">
      <ItemContent>
        <ItemTitle className="text-ui">
          {PROVIDER_LABELS[account.provider] ?? account.provider} {title}
        </ItemTitle>
        <ItemDescription className="text-meta">
          {account.type === 'oauth' ? 'Subscription' : 'API key'}
        </ItemDescription>
      </ItemContent>
      {selected ? <Badge variant="secondary">Selected</Badge> : undefined}
      <ItemActions>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Actions for ${title}`}
              />
            }
          >
            <span aria-hidden="true">⋯</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              variant="destructive"
              onClick={() => void removeAgentAccount(account.provider, account.key)}
            >
              Remove
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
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
  return (
    <div className="flex flex-col gap-6">
      <ItemGroup className="gap-2">
        {auth.reLogin.map((entry) => (
          <ReLoginRow
            key={`relogin:${entry.provider}:${entry.email ?? ''}:${entry.orgName ?? ''}`}
            entry={entry}
          />
        ))}
        {auth.accounts.map((account) => (
          <AccountRow
            key={`${account.provider}:${account.key}`}
            account={account}
            selected={
              auth.selection?.provider === account.provider &&
              auth.selection.account === account.key
            }
          />
        ))}
      </ItemGroup>
      <section className="flex flex-col gap-3" aria-label="Connect another account">
        <h3 className="text-heading">Connect another account</h3>
        <ProviderList />
      </section>
      <SignOutAll />
    </div>
  )
}
