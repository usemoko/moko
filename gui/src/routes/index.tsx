import { useQuery } from '@tanstack/react-query'
import { createRoute } from '@tanstack/react-router'

import { orpc } from '../lib/orpc'
import { Route as rootRoute } from './__root'

import '../App.css'

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: Index,
})

function Index() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: () => orpc.healthCheck({}),
  })

  const userCount = useQuery({
    queryKey: ['userCount'],
    queryFn: () => orpc.userCount({}),
  })

  return (
    <main className="container">
      <h1>Moko</h1>
      <p>Server health: {health.data ?? (health.isPending ? '…' : 'unreachable')}</p>
      <p>Users in local database: {userCount.data?.count ?? (userCount.isPending ? '…' : '—')}</p>
    </main>
  )
}
