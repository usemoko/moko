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
import { Button } from '@moko/ui/components/button'
import { LogOut } from 'lucide-react'
import { useState } from 'react'

import { signOutAgent } from '../lib/agent-auth'
import {
  ChatSharingPrompt,
  ChatSharingSetting,
  useChatSharing,
  useNewAccounts,
} from './chat-sharing-toggle'
import { ProviderList, RevealButton } from './provider-list'
import { SettingsSection } from './settings/settings-section'
import { useAgentAuthSnapshot } from './use-agent-auth/snapshot'

function SignOutAll({ onError }: { onError: (error: string | undefined) => void }) {
  const confirm = async () => {
    onError(undefined)
    try {
      await signOutAgent()
    } catch (error_) {
      onError(error_ instanceof Error ? error_.message : String(error_))
    }
  }
  return (
    <AlertDialog>
      <AlertDialogTrigger
        render={
          <Button type="button" variant="secondary" size="sm" className="text-destructive">
            <LogOut size={14} strokeWidth={1.5} aria-hidden="true" />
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
  )
}

export function AccountList() {
  const auth = useAgentAuthSnapshot()
  const sharing = useChatSharing()
  const fresh = useNewAccounts(auth.accounts)
  const [dismissed, setDismissed] = useState(false)
  const [reveal, setReveal] = useState(false)
  const [signOutError, setSignOutError] = useState<string>()
  const hasEmail = auth.accounts.some((account) => account.email !== undefined)
  const prompting =
    !dismissed && sharing.enabled === false && fresh.size > 0 && auth.accounts.length > 1
  return (
    <div className="flex flex-col gap-8">
      <SettingsSection
        title="Accounts"
        description="Moko sends your turns to the selected account. Pick a provider to connect or manage it."
        action={
          <div className="flex shrink-0 items-center gap-1">
            {hasEmail ? <RevealButton reveal={reveal} onRevealChange={setReveal} /> : undefined}
            {auth.accounts.length + auth.reLogin.length > 0 ? (
              <SignOutAll onError={setSignOutError} />
            ) : undefined}
          </div>
        }
      >
        {signOutError ? (
          <Alert variant="destructive">
            <AlertDescription>{signOutError}</AlertDescription>
          </Alert>
        ) : undefined}
        <ProviderList reveal={reveal} onRevealChange={setReveal} />
      </SettingsSection>
      <SettingsSection title="Chats across accounts">
        {prompting ? (
          <ChatSharingPrompt
            onAllow={() => {
              setDismissed(true)
              void sharing.set(true)
            }}
            onDismiss={() => setDismissed(true)}
          />
        ) : undefined}
        <ChatSharingSetting enabled={sharing.enabled} onChange={(next) => void sharing.set(next)} />
        {sharing.error ? (
          <Alert variant="destructive">
            <AlertDescription>{sharing.error}</AlertDescription>
          </Alert>
        ) : undefined}
      </SettingsSection>
    </div>
  )
}
