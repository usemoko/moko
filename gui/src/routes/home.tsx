import { Alert, AlertDescription } from '@moko/ui/components/alert'
import { Button } from '@moko/ui/components/button'
import { createRoute } from '@tanstack/react-router'
import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'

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
import { fadeSwap, Rise, Stagger } from '../lib/motion'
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

function Greeting({ text }: { text: string }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.p key={text} className="text-display text-balance" {...fadeSwap}>
        {text}
      </motion.p>
    </AnimatePresence>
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
