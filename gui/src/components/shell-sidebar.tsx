import { Button } from '@moko/ui/components/button'
import { useParams } from '@tanstack/react-router'
import { Settings } from 'lucide-react'
import { useState } from 'react'

import { useAppNavigation } from '../lib/navigation'
import { useWorkspace } from '../lib/workspace'
import { AppSidebar } from './app-sidebar'
import type { SidebarChat } from './app-sidebar'
import { DeleteConfirm } from './delete-confirm'
import type { DeleteTarget } from './delete-confirm'
import { ModelChip } from './model-chip'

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
    ...(chat.id === streamingChatId ? { streaming: true } : {}),
  }))
}

function useDeleteFlow() {
  const workspace = useWorkspace()
  const navigation = useAppNavigation()
  const params = useParams({ strict: false })
  const [target, setTarget] = useState<DeleteTarget | undefined>(undefined)

  const handleConfirm = (confirmed: DeleteTarget): void => {
    setTarget(undefined)
    const current =
      confirmed.kind === 'chat' ? params.chatId === confirmed.id : params.projectId === confirmed.id
    const run =
      confirmed.kind === 'chat'
        ? workspace.deleteChat(confirmed.id)
        : workspace.deleteProject(confirmed.id)
    void run.then(() => {
      if (current) {
        void navigation.home()
      }
    })
  }
  return { target, setTarget, handleConfirm }
}

export function ShellSidebar({ onSearch }: { onSearch: () => void }) {
  const workspace = useWorkspace()
  const navigation = useAppNavigation()
  const params = useParams({ strict: false })
  const chats = useSidebarChats()
  const flow = useDeleteFlow()

  const handleNewChat = (projectId?: string): void => {
    void workspace.createChat(projectId).then((created) => {
      void navigation.chat(created.id, created.projectId ?? undefined)
    })
  }
  const handleOpenChat = (chatId: string): void => {
    const chat = workspace.chats.find((candidate) => candidate.id === chatId)
    void navigation.chat(chatId, chat?.projectId ?? undefined)
  }
  const handleMoveChat = (chatId: string, projectId: string | null): void => {
    workspace
      .moveChat(chatId, projectId)
      .then((moved) => {
        if (params.chatId === chatId) void navigation.chat(chatId, moved.projectId ?? undefined)
      })
      .catch(() => void workspace.reload())
  }
  const handleNewProjectFromChat = (chatId: string): void => {
    const chat = workspace.chats.find((candidate) => candidate.id === chatId)
    workspace.openProjectDialog(null, {
      id: chatId,
      title: chat?.title.trim() ? chat.title : 'Untitled chat',
    })
  }
  const handleEditGoal = (projectId: string): void => {
    const project = workspace.projects.find((candidate) => candidate.id === projectId)
    if (project) {
      workspace.openProjectDialog(project)
    }
  }
  const handleDeleteChat = (chatId: string): void => {
    const chat = workspace.chats.find((candidate) => candidate.id === chatId)
    flow.setTarget({
      kind: 'chat',
      id: chatId,
      title: chat?.title.trim() ? chat.title : 'Untitled chat',
    })
  }
  const handleDeleteProject = (projectId: string): void => {
    const project = workspace.projects.find((candidate) => candidate.id === projectId)
    flow.setTarget({ kind: 'project', id: projectId, title: project?.title ?? '' })
  }
  const handleCancelDelete = (): void => flow.setTarget(undefined)
  const handleNoop = (): void => {}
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
        onRenameChat={handleNoop}
        onMoveChat={handleMoveChat}
        onNewProjectFromChat={handleNewProjectFromChat}
        onDeleteChat={handleDeleteChat}
        onOpenSources={handleOpenSources}
        onEditProjectGoal={handleEditGoal}
        onDeleteProject={handleDeleteProject}
        footer={<SidebarFooterContent onSettings={handleSettings} />}
      />
      <DeleteConfirm
        target={flow.target}
        onCancel={handleCancelDelete}
        onConfirm={flow.handleConfirm}
      />
    </>
  )
}
