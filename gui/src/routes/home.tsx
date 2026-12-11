import { Alert, AlertDescription } from '@moko/ui/components/alert'
import { Button } from '@moko/ui/components/button'
import { createRoute } from '@tanstack/react-router'

import { AsciiField } from '../components/home/ascii-field'
import { AsciiMark } from '../components/home/ascii-mark'
import { HomeComposer } from '../components/home/home-composer'
import { HomeEmpty } from '../components/home/home-empty'
import { ProjectsSection } from '../components/home/projects-section'
import { RecentChats } from '../components/home/recent-chats'
import { InlineError } from '../components/inline-error'
import { ScreenHeader } from '../components/screen-header'
import { ShellSlot } from '../components/shell-slots'
import { useAgentAuthSnapshot } from '../components/use-agent-auth/snapshot'
import { useAppNavigation } from '../lib/navigation'
import { useWorkspace } from '../lib/workspace'
import { Route as appRoute } from './app-layout'

function greeting(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Good morning.'
  if (hour >= 12 && hour < 18) return 'Good afternoon.'
  return 'Good evening.'
}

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
  if (chats.length === 0 && projects.length === 0) return <HomeEmpty />
  return (
    <>
      <ProjectsSection projects={projects} chats={chats} />
      <RecentChats chats={chats} projects={projects} />
    </>
  )
}

function HomeScreen() {
  const auth = useAgentAuthSnapshot()
  return (
    <>
      <AsciiField />
      <ScreenHeader title="Home" focusOnEntry={auth.status === 'logged-in'} />
      <div className="flex flex-col gap-6">
        <div className="flex flex-col items-start gap-3">
          <AsciiMark />
          <p className="text-display">{greeting(new Date().getHours())}</p>
        </div>
        {auth.reLogin.length > 0 ? <ReconnectAlert /> : undefined}
        <HomeBody />
      </div>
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
