import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { setAgentAuthState } from '../src/lib/agent-auth/state'
import { renderApp } from './render-app'

const CHAT_ID = '550e8400-e29b-41d4-a716-446655440000'

function stubFetch(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const path = new URL(raw, 'http://127.0.0.1:8788').pathname
      const bodies: Record<string, unknown> = {
        '/auth/status': { accounts: [], reLogin: [], selection: null },
        '/chats': { chats: [] },
        [`/chats/${CHAT_ID}`]: {
          chat: { id: CHAT_ID, title: 'Notes', createdAt: 1 },
          messages: [],
        },
        '/projects': { projects: [] },
        '/teaching/constitution': {
          version: 'constitution-v1',
          principles: [
            { text: 'Moko never claims you have mastered something.', waivable: false },
            { text: 'Moko asks you to recall before it explains.', waivable: true },
          ],
        },
      }
      const body = bodies[path] ?? { providers: [] }
      return new Response(JSON.stringify(body), {
        headers: { 'Content-Type': 'application/json' },
      })
    }),
  )
}

beforeEach(() => {
  localStorage.clear()
  document.documentElement.classList.remove('dark')
  stubFetch()
  setAgentAuthState({
    status: 'logged-in',
    accounts: [{ provider: 'anthropic', type: 'oauth', key: 'a1', email: 'me@example.com' }],
    reLogin: [],
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
})

describe('Settings screen', () => {
  it('shows the account list on the accounts tab', async () => {
    renderApp('/settings')
    expect(await screen.findByText(/me@example\.com/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sign out of all accounts' })).toBeTruthy()
  })

  it('persists the theme and toggles the dark class', async () => {
    renderApp('/settings?tab=appearance')
    fireEvent.click(await screen.findByRole('radio', { name: 'Dark' }))
    expect(localStorage.getItem('moko.theme')).toBe('dark')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    fireEvent.click(screen.getByRole('radio', { name: 'Light' }))
    expect(localStorage.getItem('moko.theme')).toBe('light')
    expect(document.documentElement.classList.contains('dark')).toBe(false)
  })

  it('persists the palette and applies it to the document', async () => {
    renderApp('/settings?tab=appearance')
    const gruvbox = await screen.findByRole('button', { name: 'Gruvbox' })
    fireEvent.click(gruvbox)
    expect(localStorage.getItem('moko.palette')).toBe('gruvbox')
    expect(document.documentElement.dataset.palette).toBe('gruvbox')
    expect(gruvbox.getAttribute('aria-pressed')).toBe('true')
  })

  it('lists keyboard shortcuts', async () => {
    renderApp('/settings')
    fireEvent.click(await screen.findByRole('tab', { name: 'Shortcuts' }))
    expect(await screen.findByText('Command palette')).toBeTruthy()
    expect(screen.getByText('Shift+Enter')).toBeTruthy()
    expect(screen.getByText('Stop reply / close panel / exit practice')).toBeTruthy()
  })

  it('shows how Moko always teaches and marks the principles you can waive', async () => {
    renderApp('/settings')
    fireEvent.click(await screen.findByRole('tab', { name: 'Teaching' }))
    expect(await screen.findByRole('heading', { name: 'How Moko always teaches' })).toBeTruthy()
    const fixed = await screen.findByRole('list', { name: 'Always' })
    expect(within(fixed).getByText(/never claims you have mastered/)).toBeTruthy()
    const waivable = screen.getByRole('list', { name: /Ask in a chat to set one aside/ })
    expect(within(waivable).getByText(/recall before it explains/)).toBeTruthy()
  })

  it('links the chat footer reconnect prompt to settings', async () => {
    const { router } = renderApp(`/chat/${CHAT_ID}`)
    setAgentAuthState({
      status: 'logged-in',
      accounts: [],
      reLogin: [{ provider: 'anthropic', cause: 'expired', email: 'me@example.com' }],
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Reconnect' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/settings'))
  })
})
