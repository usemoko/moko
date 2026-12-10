import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@moko/ui/components/alert-dialog'
import { createRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'

import { SHARING_COPY } from '../components/chat-sharing-toggle'
import { ProviderList } from '../components/provider-list'
import { useAgentAuthSnapshot } from '../components/use-agent-auth/snapshot'
import { setChatSharing } from '../lib/chat-sharing'
import { Route as rootRoute } from './__root'

function WelcomeScreen() {
  const auth = useAgentAuthSnapshot()
  const navigate = useNavigate()
  const loggedIn = auth.status === 'logged-in'
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    document.title = 'Connect an account — Moko'
    heading.current?.focus()
  }, [])

  const account = loggedIn ? auth.accounts[0] : undefined
  const finish = async (share: boolean) => {
    if (share && account !== undefined) {
      await setChatSharing(account.provider, account.key, true).catch(() => undefined)
    }
    void navigate({ to: '/', replace: true })
  }

  useEffect(() => {
    if (loggedIn && account === undefined) {
      void navigate({ to: '/', replace: true })
    }
  }, [loggedIn, account, navigate])

  return (
    <main className="grid min-h-svh grid-cols-[minmax(0,1fr)] place-items-center px-4 py-6">
      <div className="flex w-full min-w-0 max-w-md flex-col gap-6">
        <p className="text-heading">Moko</p>
        <h1 ref={heading} tabIndex={-1} className="text-display">
          Learn by doing.
        </h1>
        <p className="text-body text-muted-foreground">
          Keep an honest record of what you know. Connect an account to start.
        </p>
        <ProviderList />
      </div>
      <AlertDialog open={account !== undefined}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Share chats across accounts?</AlertDialogTitle>
            <AlertDialogDescription>
              {SHARING_COPY} Text already sent can&apos;t be recalled. You can change this anytime
              in Settings → Accounts.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => void finish(false)}>Not now</AlertDialogCancel>
            <AlertDialogAction onClick={() => void finish(true)}>Allow</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  )
}

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: '/welcome',
  component: WelcomeScreen,
})

export { WelcomeScreen }
