import { createRoute, useNavigate } from '@tanstack/react-router'
import { useEffect } from 'react'

import { ProviderList } from '../components/provider-list'
import { useAgentAuthSnapshot } from '../components/use-agent-auth/snapshot'
import { Route as rootRoute } from './__root'

function WelcomeScreen() {
  const auth = useAgentAuthSnapshot()
  const navigate = useNavigate()
  const loggedIn = auth.status === 'logged-in'

  useEffect(() => {
    if (loggedIn) {
      void navigate({ to: '/', replace: true })
    }
  }, [loggedIn, navigate])

  return (
    <main className="grid min-h-svh place-items-center px-4">
      <div className="flex w-full max-w-md flex-col gap-6">
        <p className="text-heading">Moko</p>
        <h1 className="text-display">Learn by doing.</h1>
        <p className="text-body text-muted-foreground">
          Keep an honest record of what you know. Connect an account to start.
        </p>
        <ProviderList />
      </div>
    </main>
  )
}

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: '/welcome',
  component: WelcomeScreen,
})

export { WelcomeScreen }
