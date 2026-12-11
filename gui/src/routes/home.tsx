import { Alert, AlertDescription } from '@moko/ui/components/alert'
import { Button } from '@moko/ui/components/button'
import { createRoute } from '@tanstack/react-router'
import { useState } from 'react'
import type { CSSProperties } from 'react'

import { AsciiField } from '../components/home/ascii-field'
import { AsciiMark } from '../components/home/ascii-mark'
import { pickGreeting } from '../components/home/greeting'
import { HomeComposer } from '../components/home/home-composer'
import type { Suggestion } from '../components/home/home-composer'
import { ProjectsSection } from '../components/home/projects-section'
import { RecentChats } from '../components/home/recent-chats'
import { InlineError } from '../components/inline-error'
import { ScreenHeader } from '../components/screen-header'
import { ShellSlot } from '../components/shell-slots'
import { useAgentAuthSnapshot } from '../components/use-agent-auth/snapshot'
import { useAppNavigation } from '../lib/navigation'
import { useWorkspace } from '../lib/workspace'
import { Route as appRoute } from './app-layout'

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

const SUGGESTIONS: Suggestion[] = [
  { kind: 'goal', prompt: 'I want to learn Rust from scratch' },
  { kind: 'goal', prompt: 'Help me prepare for coding interviews' },
  { kind: 'question', prompt: 'Explain closures in JavaScript' },
  { kind: 'question', prompt: 'Quiz me on Big-O notation' },
]

const rise = (i: number) => ({ '--i': i }) as CSSProperties

function CenteredHome({ relogin, greeting }: { relogin: boolean; greeting: string }) {
  return (
    <div
      data-slot="home-center"
      className="flex flex-1 flex-col items-center justify-center gap-6 pb-[12vh]"
    >
      <div className="home-rise flex flex-col items-center gap-3" style={rise(0)}>
        <AsciiMark />
        <p className="text-display">{greeting}</p>
      </div>
      {relogin ? <ReconnectAlert /> : undefined}
      <div className="home-rise w-full max-w-2xl" style={rise(1)}>
        <HomeComposer suggestions={SUGGESTIONS} />
      </div>
    </div>
  )
}

function HomeScreen() {
  const auth = useAgentAuthSnapshot()
  const { chats, projects, listError } = useWorkspace()
  const relogin = auth.reLogin.length > 0
  const [roll] = useState(Math.random)
  const greeting = pickGreeting(chats, new Date(), () => roll)
  const empty = listError === undefined && chats.length === 0 && projects.length === 0
  return (
    <>
      <AsciiField />
      <ScreenHeader title="Home" focusOnEntry={auth.status === 'logged-in'} />
      {empty ? (
        <CenteredHome relogin={relogin} greeting={greeting} />
      ) : (
        <>
          <div className="flex flex-col gap-6">
            <div className="home-rise flex flex-col items-start gap-3" style={rise(0)}>
              <AsciiMark />
              <p className="text-display">{greeting}</p>
            </div>
            {relogin ? <ReconnectAlert /> : undefined}
            <div className="home-rise flex flex-col gap-6" style={rise(1)}>
              <HomeBody />
            </div>
          </div>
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
