import { Button } from '@moko/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@moko/ui/components/dropdown-menu'
import { Ellipsis } from 'lucide-react'

import { useAppNavigation } from '../../lib/navigation'
import { useWorkspace } from '../../lib/workspace'
import { ScreenHeader } from '../screen-header'
import type { ChatSession } from './use-chat-session'

function ChatActionsMenu({ chatId, title }: { chatId: string; title: string }) {
  const { openProjectDialog } = useWorkspace()
  const handleStartProject = (): void => openProjectDialog(null, { id: chatId, title })
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label="Chat actions" />}
      >
        <Ellipsis size={16} strokeWidth={1.5} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={handleStartProject}>
          Start a Project from this chat
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function ChatHeaderActions({
  chatId,
  session,
  empty,
  onOpenPolicy,
}: {
  chatId: string
  session: ChatSession
  empty: boolean
  onOpenPolicy?: () => void
}) {
  const navigation = useAppNavigation()
  const { state, ownerProjectId } = session
  const { selected, practice } = state
  const standalone = ownerProjectId === undefined
  const handlePractice = (): void => void navigation.practice(chatId, ownerProjectId)
  const handleFocus = (): void => void navigation.focus(chatId)
  return (
    <>
      {empty ? undefined : (
        <>
          <Button type="button" variant="secondary" size="sm" onClick={handlePractice}>
            {practice?.status === 'left' ? 'Resume practice' : 'Practice'}
          </Button>
          {standalone ? (
            <Button type="button" variant="ghost" size="sm" onClick={handleFocus}>
              Focus
            </Button>
          ) : undefined}
          {onOpenPolicy === undefined ? undefined : (
            <Button type="button" variant="ghost" size="sm" onClick={onOpenPolicy}>
              Teaching
            </Button>
          )}
        </>
      )}
      {standalone && selected ? (
        <ChatActionsMenu chatId={chatId} title={selected.chat.title} />
      ) : undefined}
    </>
  )
}

export function ChatHeader({
  chatId,
  session,
  empty = false,
  onOpenPolicy,
}: {
  chatId: string
  session: ChatSession
  empty?: boolean
  onOpenPolicy?: () => void
}) {
  const navigation = useAppNavigation()
  const { projects } = useWorkspace()
  const { selected } = session.state
  const project = projects.find((candidate) => candidate.id === session.ownerProjectId)
  const handleProject = (): void => {
    if (project) {
      void navigation.project(project.id)
    }
  }
  const title = selected?.chat.title.trim() ? selected.chat.title : 'Untitled chat'
  return (
    <ScreenHeader
      crumbs={project ? [{ label: project.title, onClick: handleProject }] : []}
      title={title}
      actions={
        <ChatHeaderActions
          chatId={chatId}
          session={session}
          empty={empty}
          {...(onOpenPolicy === undefined ? {} : { onOpenPolicy })}
        />
      }
    />
  )
}
