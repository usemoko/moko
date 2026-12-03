import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { refreshAgentAuth } from '../src/lib/agent-auth'
import { setAgentAuthState } from '../src/lib/agent-auth/state'
import { findSidebar, renderApp } from './render-app'

const PROJECT_A = '660e8400-e29b-41d4-a716-446655440010'
const CHAT_CREATED = '550e8400-e29b-41d4-a716-446655440003'
const CREATED_AT = 1_700_000_000_000

const ACCOUNT = {
  provider: 'anthropic',
  type: 'oauth' as const,
  key: 'acct-1',
  email: 'learner@example.com',
}

const SELECTION = { provider: 'anthropic', account: 'acct-1', model: 'claude-sonnet-4-5' }

const PROJECT = {
  id: PROJECT_A,
  title: 'Stale reads',
  goal: 'Diagnose stale reads across replicated systems',
  path: ['Trace the write'],
  nextStep: null,
  createdAt: CREATED_AT,
  goalHistory: [{ goal: 'Diagnose stale reads across replicated systems', changedAt: CREATED_AT }],
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installSidecar() {
  const creates: string[] = []
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const path = new URL(raw, 'http://127.0.0.1:8788').pathname
    const method = (init?.method ?? 'GET').toUpperCase()
    if (path === '/auth/status') {
      return jsonResponse({ accounts: [ACCOUNT], reLogin: [], selection: SELECTION })
    }
    if (path === '/auth/providers') {
      return jsonResponse({
        providers: [{ id: 'anthropic', name: 'Claude', authTypes: ['oauth', 'api_key'] }],
      })
    }
    if (path === '/auth/models') {
      return jsonResponse({
        providers: [
          { provider: 'anthropic', models: [{ id: 'claude-sonnet-4-5', name: 'Claude Sonnet' }] },
        ],
      })
    }
    if (path === '/chats' && method === 'GET') {
      return jsonResponse({
        chats: [{ id: 'c1', title: 'Replica lag', createdAt: CREATED_AT, projectId: PROJECT_A }],
      })
    }
    if (path === '/chats' && method === 'POST') {
      creates.push(path)
      return jsonResponse({ id: CHAT_CREATED, title: '', createdAt: CREATED_AT + 1 }, 201)
    }
    if (path === `/chats/${CHAT_CREATED}`) {
      return jsonResponse({
        chat: { id: CHAT_CREATED, title: '', createdAt: CREATED_AT + 1 },
        messages: [],
      })
    }
    if (path === '/projects' && method === 'GET') {
      return jsonResponse({ projects: [PROJECT] })
    }
    if (path === `/projects/${PROJECT_A}`) {
      return jsonResponse(PROJECT)
    }
    return jsonResponse({}, 200)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { creates }
}

async function openApp() {
  const stub = installSidecar()
  await refreshAgentAuth()
  const app = renderApp()
  await findSidebar()
  await screen.findAllByText('Stale reads')
  return { ...stub, ...app }
}

class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub)
  Element.prototype.scrollIntoView = () => undefined
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Linux x86_64')
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
})

describe('Command palette', () => {
  it('opens on Ctrl+K and filters to a project', async () => {
    await openApp()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    const input = await screen.findByPlaceholderText('Search chats, Projects, or actions…')
    fireEvent.change(input, { target: { value: 'replicated' } })
    expect(await screen.findByRole('option', { name: 'Stale reads' })).toBeTruthy()
    expect(screen.queryByRole('option', { name: 'Home' })).toBeNull()
  })

  it('navigates to a project and closes', async () => {
    const { router } = await openApp()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    fireEvent.click(await screen.findByRole('option', { name: 'Stale reads' }))
    await waitFor(() => expect(router.state.location.pathname).toBe(`/p/${PROJECT_A}`))
    expect(screen.queryByPlaceholderText('Search chats, Projects, or actions…')).toBeNull()
  })

  it('New Project opens the project dialog', async () => {
    await openApp()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    fireEvent.click(await screen.findByRole('option', { name: 'New Project' }))
    expect(await screen.findByText('Create Project')).toBeTruthy()
  })

  it('sidebar Search button opens the palette', async () => {
    const sidebar = await openApp().then(() => findSidebar())
    fireEvent.click(sidebar.querySelector('[aria-label="Search"]')!)
    expect(await screen.findByPlaceholderText('Search chats, Projects, or actions…')).toBeTruthy()
  })

  it('Ctrl+N creates a chat', async () => {
    const { creates, router } = await openApp()
    fireEvent.keyDown(window, { key: 'n', ctrlKey: true })
    await waitFor(() => expect(creates).toHaveLength(1))
    await waitFor(() => expect(router.state.location.pathname).toBe(`/chat/${CHAT_CREATED}`))
  })
})
