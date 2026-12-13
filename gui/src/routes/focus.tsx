import { Button } from '@moko/ui/components/button'
import { createRoute, useParams } from '@tanstack/react-router'

import { FocusRecap } from '../components/focus-recap'
import { returnRequest } from '../components/focus/return-offers'
import { ScreenHeader } from '../components/screen-header'
import { useAppNavigation } from '../lib/navigation'
import { useWorkspace } from '../lib/workspace'
import { Route as appRoute } from './app-layout'

function FocusScreen() {
  const { chatId } = useParams({ strict: false })
  const navigation = useAppNavigation()
  const { chats, setDiscussion, openProjectDialog } = useWorkspace()
  const chat = chats.find((candidate) => candidate.id === chatId)
  const title = chat?.title.trim() ? chat.title : 'Untitled chat'

  if (chatId === undefined) {
    return
  }

  const handleBack = (): void => void navigation.chat(chatId)
  const handlePractice = (): void => void navigation.practice(chatId)
  const handleReturn = (tag: string): void =>
    void navigation.chat(chatId, undefined, { message: returnRequest(tag) })
  const handleTurnIntoProject = (): void => openProjectDialog(null, { id: chatId, title })
  const handleDiscussClaim = (payload: { claimText: string; attemptIds: string[] }): void => {
    if (payload.attemptIds.length === 0) {
      return
    }
    setDiscussion({
      scope: 'focus',
      claimText: payload.claimText,
      attemptIds: payload.attemptIds,
    })
    void navigation.chat(chatId)
  }

  return (
    <>
      <ScreenHeader crumbs={[{ label: title, onClick: handleBack }]} title="Focus" />
      <FocusRecap
        chatId={chatId}
        onDiscussClaim={handleDiscussClaim}
        onPractice={handlePractice}
        onReturn={handleReturn}
        onContinue={handleBack}
        chatTitle={title}
      />
      <div>
        <Button type="button" variant="ghost" size="sm" onClick={handleTurnIntoProject}>
          Turn this chat into a Project
        </Button>
      </div>
    </>
  )
}

export const Route = createRoute({
  getParentRoute: () => appRoute,
  path: '/chat/$chatId/focus',
  component: FocusScreen,
})

export { FocusScreen }
