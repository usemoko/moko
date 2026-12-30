import { cleanup, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'

import { refreshAgentAuth } from '../src/lib/agent-auth'
import { setAgentAuthState } from '../src/lib/agent-auth/state'
import { CHAT_ID, PROJECT_ID, installGroundedSidecar } from './grounded-chat-helpers'
import { renderApp } from './render-app'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
})

function sentTexts(posts: { path: string; body: unknown }[]): string[] {
  return posts
    .filter((post) => post.path === '/chat')
    .map((post) => (post.body as { text?: string }).text ?? '')
}

it('sends a second launched message into a chat that is already open', async () => {
  const { posts } = installGroundedSidecar()
  await refreshAgentAuth()
  const { router } = renderApp(`/p/${PROJECT_ID}/chat/${CHAT_ID}?message=First%20step`)
  await waitFor(() => expect(sentTexts(posts)).toEqual(['First step']), {
    timeout: 5000,
  })

  await router.navigate({
    to: '/p/$projectId/chat/$chatId',
    params: { projectId: PROJECT_ID, chatId: CHAT_ID },
    search: { message: 'Second step' },
  } as never)

  await waitFor(() => expect(sentTexts(posts)).toEqual(['First step', 'Second step']), {
    timeout: 5000,
  })
})
