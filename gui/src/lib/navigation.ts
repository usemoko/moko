import { ReasoningLevel } from '@moko/agent-contract'
import type { ChatAttachmentUpload } from '@moko/agent-contract'
import { useNavigate } from '@tanstack/react-router'
import { useMemo } from 'react'

export interface ChatStart {
  start?: 'practice' | 'feedback' | 'plan'
  problemId?: string
  message?: string
}

export interface ComposerStart {
  chatId: string
  text: string
  sourceIds: string[]
  files?: ChatAttachmentUpload[]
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

function routePath(path: string) {
  const url = new URL(path, window.location.origin)
  let parts: string[]
  try {
    parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  } catch {
    return undefined
  }
  if (url.pathname === '/') return { to: '/' as const }
  if (url.pathname === '/welcome') return { to: '/welcome' as const }
  if (url.pathname === '/settings') return { to: '/settings' as const }
  if (parts.length === 2 && parts[0] === 'chat')
    return { to: '/chat/$chatId' as const, params: { chatId: parts[1] } }
  if (parts.length === 3 && parts[0] === 'chat' && parts[2] === 'focus')
    return { to: '/chat/$chatId/focus' as const, params: { chatId: parts[1] } }
  if (parts.length === 3 && parts[0] === 'chat' && parts[2] === 'practice')
    return { to: '/chat/$chatId/practice' as const, params: { chatId: parts[1] } }
  if (parts.length === 2 && parts[0] === 'p')
    return { to: '/p/$projectId' as const, params: { projectId: parts[1] } }
  if (parts.length === 3 && parts[0] === 'p' && parts[2] === 'sources')
    return { to: '/p/$projectId/sources' as const, params: { projectId: parts[1] } }
  if (parts.length === 3 && parts[0] === 'p' && parts[2] === 'practice')
    return { to: '/p/$projectId/practice' as const, params: { projectId: parts[1] } }
  if (parts.length === 4 && parts[0] === 'p' && parts[2] === 'chat')
    return {
      to: '/p/$projectId/chat/$chatId' as const,
      params: { projectId: parts[1], chatId: parts[3] },
    }
  return undefined
}

export function useAppNavigation() {
  const navigate = useNavigate()
  return useMemo(
    () => ({
      home: () => navigate({ to: '/' }),
      path: (path: string) => {
        const target = routePath(path)
        if (target) {
          const url = new URL(path, window.location.origin)
          const hash = url.hash.slice(1)
          const search = Object.fromEntries(url.searchParams)
          if (target.to === '/chat/$chatId' || target.to === '/p/$projectId/chat/$chatId') {
            return navigate({
              ...target,
              search: {
                ...(search.start === 'practice' ||
                search.start === 'feedback' ||
                search.start === 'plan'
                  ? { start: search.start }
                  : {}),
                ...(typeof search.problemId === 'string' ? { problemId: search.problemId } : {}),
                ...(typeof search.message === 'string' ? { message: search.message } : {}),
              },
              hash,
            })
          }
          return navigate({ ...target, search, hash })
        }
        return navigate({ to: '/not-found' })
      },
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
