import { ReasoningLevel } from '@moko/agent-contract'
import { useNavigate } from '@tanstack/react-router'
import { useMemo } from 'react'

export interface ChatStart {
  start?: 'practice' | 'feedback'
  problemId?: string
  message?: string
}

export interface ComposerStart {
  chatId: string
  text: string
  sourceIds: string[]
  reasoning?: ReasoningLevel
}

export function readComposerStart(state: object): ComposerStart | undefined {
  const start = 'composerStart' in state ? state.composerStart : undefined
  if (!start || typeof start !== 'object') return
  if (!('chatId' in start) || typeof start.chatId !== 'string') return
  if (!('text' in start) || typeof start.text !== 'string') return
  if (!('sourceIds' in start) || !Array.isArray(start.sourceIds)) return
  if (!start.sourceIds.every((id: unknown) => typeof id === 'string')) return
  if (
    'reasoning' in start &&
    start.reasoning !== undefined &&
    !ReasoningLevel.allows(start.reasoning)
  ) {
    return
  }
  return start as ComposerStart
}

export function useAppNavigation() {
  const navigate = useNavigate()
  return useMemo(
    () => ({
      home: () => navigate({ to: '/' }),
      path: (path: string) => navigate({ to: path as never }),
      welcome: () => navigate({ to: '/welcome' }),
      settings: () => navigate({ to: '/settings' }),
      chat: (
        chatId: string,
        projectId?: string,
        search: ChatStart = {},
        composerStart?: ComposerStart,
      ) =>
        projectId === undefined
          ? navigate({
              to: '/chat/$chatId',
              params: { chatId },
              search,
              state: (state) => ({ ...state, composerStart }),
            })
          : navigate({
              to: '/p/$projectId/chat/$chatId',
              params: { projectId, chatId },
              search,
              state: (state) => ({ ...state, composerStart }),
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
