import { createRoute } from '@tanstack/react-router'

import { Route as appRoute } from './app-layout'

function NotFoundScreen() {
  return <main className="p-6 text-body">Page not found.</main>
}

export const Route = createRoute({
  getParentRoute: () => appRoute,
  path: '/not-found',
  component: NotFoundScreen,
})
