import { useNavigate } from '@tanstack/react-router'
import { useMemo } from 'react'

export interface ChatStart {
  start?: 'practice' | 'feedback'
  problemId?: string
  message?: string
}

export function useAppNavigation() {
  const navigate = useNavigate()
  return useMemo(
    () => ({
      home: () => navigate({ to: '/' }),
      path: (path: string) => navigate({ to: path as never }),
      welcome: () => navigate({ to: '/welcome' }),
      settings: () => navigate({ to: '/settings' }),
      chat: (chatId: string, projectId?: string, search: ChatStart = {}) =>
        projectId === undefined
          ? navigate({ to: '/chat/$chatId', params: { chatId }, search })
          : navigate({
              to: '/p/$projectId/chat/$chatId',
              params: { projectId, chatId },
              search,
            }),
      project: (projectId: string) => navigate({ to: '/p/$projectId', params: { projectId } }),
      sources: (projectId: string) =>
        navigate({ to: '/p/$projectId/sources', params: { projectId } }),
      focus: (chatId: string) => navigate({ to: '/chat/$chatId/focus', params: { chatId } }),
      practice: (chatId: string, projectId?: string) =>
        projectId === undefined
          ? navigate({ to: '/chat/$chatId/practice', params: { chatId } })
          : navigate({ to: '/p/$projectId/practice', params: { projectId } }),
    }),
    [navigate],
  )
}
