import { Navigate, Outlet, createRoute } from '@tanstack/react-router'

import { AppShell } from '../components/app-shell'
import { ShellSidebar } from '../components/shell-sidebar'
import { ShellSlotsProvider, useShellSlotTargets } from '../components/shell-slots'
import { useAgentAuthSnapshot } from '../components/use-agent-auth/snapshot'
import { WorkspaceProjectDialog } from '../components/workspace-project-dialog'
import { useWorkspace } from '../lib/workspace'
import { Route as rootRoute } from './__root'

function AppLayout() {
  const auth = useAgentAuthSnapshot()
  const { listError } = useWorkspace()
  const { elements, refs } = useShellSlotTargets()

  if (auth.status === 'logged-out' && auth.reLogin.length === 0) {
    return <Navigate to="/welcome" replace />
  }

  return (
    <ShellSlotsProvider elements={elements}>
      <AppShell
        sidebar={<ShellSidebar />}
        header={<div ref={refs.header} />}
        panel={<div ref={refs.panel} className="flex min-h-0" />}
        footer={<div ref={refs.footer} />}
      >
        {listError ? <p role="alert">{listError}</p> : undefined}
        <Outlet />
      </AppShell>
      <WorkspaceProjectDialog />
    </ShellSlotsProvider>
  )
}

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  component: AppLayout,
})
