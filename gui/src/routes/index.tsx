import { useQuery } from '@tanstack/react-query'
import { createRoute } from '@tanstack/react-router'
import { useEffect, useReducer, useState } from 'react'

import { getToken, isPending, signOut, subscribe } from '../lib/auth'
import { startGitHubSignIn } from '../lib/auth-flow'
import { orpc, serverUrl } from '../lib/orpc'
import { Route as rootRoute } from './__root'

import '../App.css'

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: Index,
})

function ServerStats() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: () => orpc.healthCheck({}),
  })
  const userCount = useQuery({
    queryKey: ['userCount'],
    queryFn: () => orpc.userCount({}),
  })
  return (
    <>
      <p>Server health: {health.data ?? (health.isPending ? '…' : 'unreachable')}</p>
      <p>Users in local database: {userCount.data?.count ?? (userCount.isPending ? '…' : '—')}</p>
    </>
  )
}

/** Shown while signed in; the privateData query only succeeds via the bearer token.
 * @returns {React.JSX.Element} the signed-in panel.
 */
function SignedInPanel() {
  const privateData = useQuery({
    queryKey: ['privateData'],
    queryFn: () => orpc.privateData({}),
    retry: false,
  })
  // The contract types `user` as unknown; narrow before reading the email.
  const sessionUser = privateData.data?.user
  const userEmail =
    typeof sessionUser === 'object' &&
    sessionUser !== null &&
    'email' in sessionUser &&
    typeof sessionUser.email === 'string'
      ? sessionUser.email
      : undefined
  return (
    <>
      <p>Signed in as {userEmail ?? '…'}</p>
      <button type="button" onClick={() => void signOut(serverUrl)}>
        Sign out
      </button>
    </>
  )
}

function SignInPanel() {
  const [flowError, setFlowError] = useState<string | undefined>()
  const onSignIn = async () => {
    setFlowError(undefined)
    try {
      await startGitHubSignIn()
    } catch (error) {
      setFlowError(error instanceof Error ? error.message : String(error))
    }
  }
  return (
    <>
      <button type="button" disabled={isPending()} onClick={() => void onSignIn()}>
        {isPending() ? 'Waiting for browser…' : 'Sign in with GitHub'}
      </button>
      {flowError ? <p role="alert">Sign-in failed: {flowError}</p> : undefined}
    </>
  )
}

function Index() {
  const [, bump] = useReducer((count: number) => count + 1, 0)
  useEffect(() => subscribe(bump), [])
  return (
    <main className="container">
      <h1>Moko</h1>
      <ServerStats />
      {getToken() ? <SignedInPanel /> : <SignInPanel />}
    </main>
  )
}
