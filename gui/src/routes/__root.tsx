import { Outlet, createRootRoute } from '@tanstack/react-router'

import { WorkspaceProvider } from '../lib/workspace'

function RootLayout() {
  return (
    <WorkspaceProvider>
      <Outlet />
    </WorkspaceProvider>
  )
}

function NotFound() {
  return <main className="p-6 text-body">Page not found.</main>
}

export const Route = createRootRoute({
  component: RootLayout,
  notFoundComponent: NotFound,
})
