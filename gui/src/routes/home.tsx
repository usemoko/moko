import { createRoute } from '@tanstack/react-router'
import { useState } from 'react'

import { AgentAuthSection } from '../components/agent-auth-section'
import { Composer } from '../components/composer'
import { ModelChip } from '../components/model-chip'
import { ScreenHeader } from '../components/screen-header'
import { ShellSlot } from '../components/shell-slots'
import { useAgentAuthSnapshot } from '../components/use-agent-auth/snapshot'
import { useAppNavigation } from '../lib/navigation'
import { useWorkspace } from '../lib/workspace'
import { Route as appRoute } from './app-layout'

function HomeComposer() {
  const auth = useAgentAuthSnapshot()
  const { createChat } = useWorkspace()
  const navigation = useAppNavigation()
  const [draft, setDraft] = useState('')
  const [starting, setStarting] = useState(false)
  const canUseProvider = auth.status === 'logged-in' && auth.selection != null

  const handleSubmit = (message: string): void => {
    setStarting(true)
    void createChat()
      .then((created) => navigation.chat(created.id, undefined, { message }))
      .finally(() => setStarting(false))
  }

  return (
    <Composer
      value={draft}
      onChange={setDraft}
      onSubmit={handleSubmit}
      disabledReason={
        canUseProvider && !starting ? undefined : 'Connect an account to start chatting'
      }
      footerEnd={<ModelChip />}
    />
  )
}

function HomeScreen() {
  const auth = useAgentAuthSnapshot()
  return (
    <>
      <ScreenHeader title="Home" />
      <p className="text-ui">Select a chat or start a new one.</p>
      {auth.reLogin.length > 0 ? <AgentAuthSection /> : undefined}
      <ShellSlot name="footer">
        <HomeComposer />
      </ShellSlot>
    </>
  )
}

export const Route = createRoute({
  getParentRoute: () => appRoute,
  path: '/',
  component: HomeScreen,
})

export { HomeScreen }
