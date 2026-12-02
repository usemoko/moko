import { createRoute } from '@tanstack/react-router'

import { AgentAuthSection } from '../components/agent-auth-section'
import { ScreenHeader } from '../components/screen-header'
import { Route as appRoute } from './app-layout'

function SettingsScreen() {
  return (
    <>
      <ScreenHeader title="Settings" />
      <AgentAuthSection />
    </>
  )
}

export const Route = createRoute({
  getParentRoute: () => appRoute,
  path: '/settings',
  component: SettingsScreen,
})

export { SettingsScreen }
