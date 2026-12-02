import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { refreshAgentAuth } from '../src/lib/agent-auth'
import { renderApp } from './render-app'

const CHAT_A = '550e8400-e29b-41d4-a716-446655440000'
const PROJECT_A = '660e8400-e29b-41d4-a716-446655440010'
const CREATED_AT = 1_700_000_000_000

const PROJECT = {
  id: PROJECT_A,
  title: 'Stale reads',
  goal: 'Diagnose stale reads',
  path: ['Trace the write'],
  nextStep: null,
  createdAt: CREATED_AT,
  goalHistory: [{ goal: 'Diagnose stale reads', changedAt: CREATED_AT }],
}

async function projectsSection(): Promise<HTMLElement> {
  return screen.findByRole('region', { name: 'Projects' })
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function install(options: { chats: boolean; projects: boolean }) {
  const posts: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const path = new URL(raw, 'http://127.0.0.1:8788').pathname
      const method = (
        init?.method ?? (input instanceof Request ? input.method : 'GET')
      ).toUpperCase()
      if (path === '/auth/status') {
        return json({
          accounts: [{ provider: 'anthropic', type: 'oauth', key: 'a', email: 'l@example.com' }],
          reLogin: [],
          selection: { provider: 'anthropic', account: 'a', model: 'm' },
        })
      }
      if (path === '/auth/providers') return json({ providers: [] })
      if (path === '/auth/models') return json({ providers: [] })
      if (path === '/projects' && method === 'GET') {
        return json({ projects: options.projects ? [PROJECT] : [] })
      }
      if (path === '/chats' && method === 'GET') {
        const chats = options.chats
          ? [{ id: CHAT_A, title: 'Why stale?', createdAt: CREATED_AT }]
          : []
        return json({ chats })
      }
      if (method === 'POST' && path.endsWith('/chats')) {
        posts.push(path)
        return json({ id: CHAT_A, title: '', createdAt: CREATED_AT }, 201)
      }
      return json({ error: 'unhandled' }, 404)
    }),
  )
  return { posts }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('home screen', () => {
  it('renders a greeting', async () => {
    install({ chats: false, projects: false })
    renderApp('/')
    expect(await screen.findByText(/^Good (morning|afternoon|evening)\.$/u)).toBeTruthy()
    expect(await screen.findByText('Start learning')).toBeTruthy()
  })

  it('project card navigates to the project', async () => {
    install({ chats: true, projects: true })
    const { router } = renderApp('/')
    fireEvent.click(within(await projectsSection()).getByRole('button', { name: /Stale reads/u }))
    await waitFor(() => expect(router.state.location.pathname).toBe(`/p/${PROJECT_A}`))
  })

  it('New Project card opens the dialog', async () => {
    install({ chats: true, projects: true })
    renderApp('/')
    fireEvent.click(within(await projectsSection()).getByRole('button', { name: /New Project/u }))
    expect(await screen.findByText('Create Project')).toBeTruthy()
  })

  it('hides continue cards with no chats', async () => {
    install({ chats: false, projects: true })
    renderApp('/')
    await projectsSection()
    expect(screen.queryByRole('region', { name: 'Continue' })).toBeNull()
  })

  it('sends into the selected project', async () => {
    await refreshAgentAuth().catch(() => undefined)
    const stub = install({ chats: false, projects: true })
    renderApp('/')
    await refreshAgentAuth()
    fireEvent.click(await screen.findByRole('button', { name: 'Standalone' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Stale reads' }))
    const box = await waitFor(() => {
      const el = screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement
      if (el.disabled) throw new Error('disabled')
      return el
    })
    fireEvent.change(box, { target: { value: 'hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(stub.posts).toContain(`/projects/${PROJECT_A}/chats`))
  })
})
