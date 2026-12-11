import { Navigate, Outlet, createRoute } from '@tanstack/react-router'
import { useCallback, useState } from 'react'

import { AppShell } from '../components/app-shell'
import { CommandPalette } from '../components/command-palette'
import { ShellSidebar } from '../components/shell-sidebar'
import { ShellSlotsProvider, useShellSlotTargets } from '../components/shell-slots'
import { useAgentAuthSnapshot } from '../components/use-agent-auth/snapshot'
import { useGlobalShortcuts } from '../components/use-global-shortcuts'
import { WorkspaceProjectDialog } from '../components/workspace-project-dialog'
import { useAppNavigation } from '../lib/navigation'
import { useWorkspace } from '../lib/workspace'
import { Route as rootRoute } from './__root'

function AppLayout() {
  const auth = useAgentAuthSnapshot()
  const { listError, createChat } = useWorkspace()
  const navigation = useAppNavigation()
  const { elements, refs } = useShellSlotTargets()
  const [paletteOpen, setPaletteOpen] = useState(false)

  const handleTogglePalette = useCallback((): void => setPaletteOpen((open) => !open), [])
  const handleOpenPalette = useCallback((): void => setPaletteOpen(true), [])
  const handleNewChat = useCallback((): void => {
    void createChat().then((created) => {
      void navigation.chat(created.id, created.projectId ?? undefined)
    })
  }, [createChat, navigation])
  const handleSettings = useCallback((): void => void navigation.settings(), [navigation])

  useGlobalShortcuts({
    onPalette: handleTogglePalette,
    onNewChat: handleNewChat,
    onSettings: handleSettings,
  })

  if ((auth.status === 'logged-out' || auth.status === 'error') && auth.reLogin.length === 0) {
    return <Navigate to="/welcome" replace />
  }

  return (
    <ShellSlotsProvider elements={elements}>
      <AppShell
        sidebar={<ShellSidebar onSearch={handleOpenPalette} />}
        header={<div ref={refs.header} />}
        panel={<div ref={refs.panel} className="flex h-svh min-h-0 shrink-0" />}
        footer={<div ref={refs.footer} />}
      >
        {listError ? <p role="alert">{listError}</p> : undefined}
        <Outlet />
      </AppShell>
      <WorkspaceProjectDialog />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </ShellSlotsProvider>
  )
}

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  component: AppLayout,
})
