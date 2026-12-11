import { Outlet, createRootRoute } from '@tanstack/react-router'

import { AppMotion } from '../lib/motion'
import { WorkspaceProvider } from '../lib/workspace'

function RootLayout() {
  return (
    <AppMotion>
      <WorkspaceProvider>
        <Outlet />
      </WorkspaceProvider>
    </AppMotion>
  )
}

function NotFound() {
  return <main className="p-6 text-body">Page not found.</main>
}

export const Route = createRootRoute({
  component: RootLayout,
  notFoundComponent: NotFound,
})
