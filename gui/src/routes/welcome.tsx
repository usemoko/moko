import { createRoute, useNavigate } from '@tanstack/react-router'
import { useEffect } from 'react'

import { AgentAuthSection } from '../components/agent-auth-section'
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
    <main className="mx-auto flex min-h-svh w-full max-w-measure flex-col justify-center gap-6 px-6 py-8">
      <h1 className="text-heading">Welcome to Moko</h1>
      <AgentAuthSection />
    </main>
  )
}

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: '/welcome',
  component: WelcomeScreen,
})

export { WelcomeScreen }
