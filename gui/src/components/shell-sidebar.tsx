import { Button } from '@moko/ui/components/button'
import { useParams } from '@tanstack/react-router'
import { Settings } from 'lucide-react'

import { useAppNavigation } from '../lib/navigation'
import { useWorkspace } from '../lib/workspace'
import { AppSidebar } from './app-sidebar'
import type { SidebarChat } from './app-sidebar'
import { ModelChip } from './model-chip'
import { useChatActions } from './use-chat-actions'

function SidebarFooterContent({ onSettings }: { onSettings: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <ModelChip />
      <Button variant="ghost" size="icon-sm" aria-label="Settings" onClick={onSettings}>
        <Settings size={16} strokeWidth={1.5} aria-hidden="true" />
      </Button>
    </div>
  )
}

function useSidebarChats(): SidebarChat[] {
  const { chats, streamingChatId } = useWorkspace()
  return chats.map((chat) => ({
    id: chat.id,
    title: chat.title,
    ...(chat.projectId == null ? {} : { projectId: chat.projectId }),
    ...(chat.thread === undefined ? {} : { thread: chat.thread }),
    ...(chat.id === streamingChatId ? { streaming: true } : {}),
  }))
}

export function ShellSidebar({ onSearch }: { onSearch: () => void }) {
  const workspace = useWorkspace()
  const navigation = useAppNavigation()
  const params = useParams({ strict: false })
  const chats = useSidebarChats()
  const actions = useChatActions()

  const handleNewChat = (projectId?: string): void => {
    void workspace.createChat(projectId).then((created) => {
      void navigation.chat(created.id, created.projectId ?? undefined)
    })
  }
  const handleOpenChat = (chatId: string): void => {
    const chat = workspace.chats.find((candidate) => candidate.id === chatId)
    void navigation.chat(chatId, chat?.projectId ?? undefined)
  }
  const handleEditGoal = (projectId: string): void => {
    const project = workspace.projects.find((candidate) => candidate.id === projectId)
    if (project) {
      workspace.openProjectDialog(project)
    }
  }
  const handleHome = (): void => void navigation.home()
  const handleNewProject = (): void => workspace.openProjectDialog(null)
  const handleOpenProject = (projectId: string): void => void navigation.project(projectId)
  const handleOpenSources = (projectId: string): void => void navigation.sources(projectId)
  const handleSettings = (): void => void navigation.settings()

  return (
    <>
      <AppSidebar
        projects={workspace.projects}
        chats={chats}
        {...(params.chatId === undefined ? {} : { activeChatId: params.chatId })}
        {...(params.projectId === undefined ? {} : { activeProjectId: params.projectId })}
        onHome={handleHome}
        onSearch={onSearch}
        onNewChat={handleNewChat}
        onNewProject={handleNewProject}
        onOpenChat={handleOpenChat}
        onOpenProject={handleOpenProject}
        onRenameChat={actions.onRenameChat}
        onMoveChat={actions.onMoveChat}
        threadsFor={actions.threadsFor}
        onSetThread={actions.onSetThread}
        onNewProjectFromChat={actions.onNewProjectFromChat}
        onDeleteChat={actions.onDeleteChat}
        onOpenSources={handleOpenSources}
        onEditProjectGoal={handleEditGoal}
        onDeleteProject={actions.onDeleteProject}
        footer={<SidebarFooterContent onSettings={handleSettings} />}
      />
      {actions.confirm}
    </>
  )
}
