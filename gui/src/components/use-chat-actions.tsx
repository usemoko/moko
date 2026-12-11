import { useParams } from '@tanstack/react-router'
import { useState } from 'react'
import type { ReactNode } from 'react'

import { useAppNavigation } from '../lib/navigation'
import { useWorkspace } from '../lib/workspace'
import type { ChatMenuHandlers } from './chat-menu'
import { DeleteConfirm } from './delete-confirm'
import type { DeleteTarget } from './delete-confirm'

export interface ChatActions extends ChatMenuHandlers {
  onMoveChat: (chatId: string, projectId: string | null) => void
  onNewProjectFromChat: (chatId: string) => void
  onDeleteProject: (projectId: string) => void
  confirm: ReactNode
}

const untitled = (title?: string): string => (title?.trim() ? title : 'Untitled chat')

export function useChatActions(): ChatActions {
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
      if (current) void navigation.home()
    })
  }
  const findChat = (chatId: string) => workspace.chats.find((chat) => chat.id === chatId)

  return {
    onRenameChat: () => {},
    onMoveChat: (chatId, projectId) => {
      workspace
        .moveChat(chatId, projectId)
        .then((moved) => {
          if (params.chatId === chatId) void navigation.chat(chatId, moved.projectId ?? undefined)
        })
        .catch(() => void workspace.reload())
    },
    onNewProjectFromChat: (chatId) =>
      workspace.openProjectDialog(null, { id: chatId, title: untitled(findChat(chatId)?.title) }),
    onDeleteChat: (chatId) =>
      setTarget({ kind: 'chat', id: chatId, title: untitled(findChat(chatId)?.title) }),
    onDeleteProject: (projectId) => {
      const project = workspace.projects.find((candidate) => candidate.id === projectId)
      setTarget({ kind: 'project', id: projectId, title: project?.title ?? '' })
    },
    confirm: (
      <DeleteConfirm
        target={target}
        onCancel={() => setTarget(undefined)}
        onConfirm={handleConfirm}
      />
    ),
  }
}
