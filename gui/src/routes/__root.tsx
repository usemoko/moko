import { Outlet, createRootRoute } from '@tanstack/react-router'

import { WorkspaceProvider } from '../lib/workspace'

function RootLayout() {
  return (
    <WorkspaceProvider>
      <Outlet />
    </WorkspaceProvider>
  )
}

export const Route = createRootRoute({
  component: RootLayout,
})
