import { Alert, AlertDescription } from '@moko/ui/components/alert'
import { Button } from '@moko/ui/components/button'
import { createRoute } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { AsciiField } from '../components/home/ascii-field'
import { AsciiMark } from '../components/home/ascii-mark'
import { pickGreeting } from '../components/home/greeting'
import { GreetingText as Greeting } from '../components/home/greeting-text'
import { HomeComposer } from '../components/home/home-composer'
import { ProjectsSection } from '../components/home/projects-section'
import { RecentChats } from '../components/home/recent-chats'
import { SUGGESTIONS } from '../components/home/suggestions'
import { InlineError } from '../components/inline-error'
import { ScreenHeader } from '../components/screen-header'
import { ShellSlot } from '../components/shell-slots'
import { useAgentAuthSnapshot } from '../components/use-agent-auth/snapshot'
import { saveHomeShell } from '../lib/home-shell'
import { Rise, Stagger } from '../lib/motion'
import { useAppNavigation } from '../lib/navigation'
import { whenIdle } from '../lib/when-idle'
import { useWorkspace } from '../lib/workspace'
import { Route as appRoute } from './app-layout'

const SHELL_SAVE_DELAY_MS = 1000

function ReconnectAlert() {
  const navigation = useAppNavigation()
  const handleReconnect = (): void => void navigation.settings()
  return (
    <Alert variant="warning">
      <AlertDescription>Your account needs to sign in again.</AlertDescription>
      <Button size="sm" onClick={handleReconnect}>
        Reconnect
      </Button>
    </Alert>
  )
}

function HomeBody() {
  const { chats, projects, listError, reload } = useWorkspace()
  const handleRetry = (): void => void reload()
  if (listError !== undefined) return <InlineError message={listError} onRetry={handleRetry} />
  return (
    <>
      <ProjectsSection projects={projects} chats={chats} />
      <RecentChats chats={chats} projects={projects} />
    </>
  )
}

function CenteredHome({ relogin, greeting }: { relogin: boolean; greeting: string }) {
  return (
    <Stagger
      data-slot="home-center"
      className="flex flex-1 flex-col items-center justify-center gap-6 pb-[12vh]"
    >
      <Rise className="flex flex-col items-center gap-3 text-center">
        <AsciiMark speaks />
        <Greeting text={greeting} />
      </Rise>
      {relogin ? <ReconnectAlert /> : undefined}
      <Rise className="w-full max-w-2xl">
        <HomeComposer suggestions={SUGGESTIONS} />
      </Rise>
    </Stagger>
  )
}

function HomeScreen() {
  const auth = useAgentAuthSnapshot()
  const { chats, projects, listError } = useWorkspace()
  const relogin = auth.reLogin.length > 0
  const [roll] = useState(Math.random)
  const greeting = pickGreeting(chats, new Date(), () => roll)
  const empty = listError === undefined && chats.length === 0 && projects.length === 0
  useEffect(() => {
    let cancelIdle = (): void => undefined
    const timer = setTimeout(() => (cancelIdle = whenIdle(saveHomeShell)), SHELL_SAVE_DELAY_MS)
    return () => {
      clearTimeout(timer)
      cancelIdle()
    }
  }, [chats, projects, auth.status])
  return (
    <>
      <AsciiField />
      <ScreenHeader title="Home" focusOnEntry={auth.status === 'logged-in'} />
      {empty ? (
        <CenteredHome relogin={relogin} greeting={greeting} />
      ) : (
        <>
          <Stagger className="flex flex-col gap-6">
            <Rise className="flex flex-col items-start gap-3">
              <AsciiMark speaks />
              <Greeting text={greeting} />
            </Rise>
            {relogin ? <ReconnectAlert /> : undefined}
            <Rise className="flex flex-col gap-6">
              <HomeBody />
            </Rise>
          </Stagger>
          <ShellSlot name="footer">
            <HomeComposer />
          </ShellSlot>
        </>
      )}
    </>
  )
}

export const Route = createRoute({
  getParentRoute: () => appRoute,
  path: '/',
  component: HomeScreen,
})

export { HomeScreen }
