import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { refreshAgentAuth } from '../src/lib/agent-auth'
import { renderApp } from './render-app'

const CHAT_A = '550e8400-e29b-41d4-a716-446655440000'
const PROJECT_A = '660e8400-e29b-41d4-a716-446655440010'
const SOURCE_A = '770e8400-e29b-41d4-a716-446655440020'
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
  await screen.findByRole('button', { name: 'Overview' })
  return screen.getByRole('region', { name: 'Projects' })
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function install(options: { chats: boolean; projects: boolean; chatInProject?: boolean }) {
  const posts: string[] = []
  const turns: unknown[] = []
  let createdInProject = false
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
      if (path === '/auth/models') {
        return json({
          providers: [{ provider: 'anthropic', models: [{ id: 'm', name: 'Claude' }] }],
        })
      }
      if (path === '/projects' && method === 'GET') {
        return json({ projects: options.projects ? [PROJECT] : [] })
      }
      if (path === '/chats' && method === 'GET') {
        const chats = options.chats
          ? [
              {
                id: CHAT_A,
                title: 'Why stale?',
                createdAt: CREATED_AT,
                ...(options.chatInProject === true ? { projectId: PROJECT_A } : {}),
              },
            ]
          : []
        return json({ chats })
      }
      if (method === 'POST' && path.endsWith('/chats')) {
        posts.push(path)
        createdInProject = path.startsWith('/projects/')
        return json(
          {
            id: CHAT_A,
            title: '',
            createdAt: CREATED_AT,
            ...(createdInProject ? { projectId: PROJECT_A } : {}),
          },
          201,
        )
      }
      if (path === `/chats/${CHAT_A}` && method === 'DELETE') {
        posts.push(`DELETE ${path}`)
        return new Response(null, { status: 204 })
      }
      if (path === `/chats/${CHAT_A}`) {
        return json({
          chat: {
            id: CHAT_A,
            title: '',
            createdAt: CREATED_AT,
            ...(createdInProject ? { projectId: PROJECT_A } : {}),
          },
          messages: [],
        })
      }
      if (path === `/chats/${CHAT_A}/practice`) return json({ problem: null })
      if (path === `/projects/${PROJECT_A}/sources`) {
        return json({ sources: [{ id: SOURCE_A, name: 'Révision Notes.pdf', kind: 'pdf' }] })
      }
      if (path === '/chat' && method === 'POST') {
        turns.push(JSON.parse(String(init?.body)))
        return new Response(
          'event: done\ndata: {"text":"Got it.","provider":"anthropic","account":"a","model":"m"}\n\n',
          { headers: { 'Content-Type': 'text/event-stream' } },
        )
      }
      return json({ error: 'unhandled' }, 404)
    }),
  )
  return { posts, turns }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('home screen', () => {
  it('renders a greeting', async () => {
    install({ chats: false, projects: false })
    renderApp('/')
    expect(await screen.findByRole('list', { name: 'Suggested prompts' })).toBeTruthy()
  })

  it('deletes a chat from the Recent chats context menu', async () => {
    const stub = install({ chats: true, projects: false })
    renderApp('/')
    const recent = await screen.findByRole('region', { name: 'Recent chats' })
    fireEvent.contextMenu(await within(recent).findByRole('button', { name: /Why stale\?/u }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    const dialog = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete chat' }))
    await waitFor(() => expect(stub.posts).toContain(`DELETE /chats/${CHAT_A}`))
  })

  it('project Overview navigates to the project', async () => {
    install({ chats: true, projects: true })
    const { router } = renderApp('/')
    fireEvent.click(within(await projectsSection()).getByRole('button', { name: 'Overview' }))
    await waitFor(() => expect(router.state.location.pathname).toBe(`/p/${PROJECT_A}`))
  })

  it('project Continue reopens its most recent chat', async () => {
    install({ chats: true, projects: true, chatInProject: true })
    const { router } = renderApp('/')
    fireEvent.click(
      await within(await projectsSection()).findByRole('button', { name: 'Continue' }),
    )
    await waitFor(() => expect(router.state.location.pathname).toContain(CHAT_A))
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
    await within(await projectsSection()).findByText('Stale reads')
    fireEvent.click(screen.getByRole('button', { name: 'Standalone' }))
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

  it('sends the new chat draft and selected Project source without putting them in the URL', async () => {
    const stub = install({ chats: false, projects: true })
    const { router } = renderApp('/')
    await refreshAgentAuth()
    await within(await projectsSection()).findByText(PROJECT.title)
    fireEvent.click(screen.getByRole('button', { name: 'Standalone' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: PROJECT.title }))
    const box = screen.getByRole('textbox', { name: 'Message' })
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: 'Summarize @"re\u0301vision' } })
    const option = await screen.findByRole('option', { name: /Révision Notes/u })
    expect(option.dataset.slot).toBe('button')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(screen.getByRole('button', { name: 'Remove Révision Notes.pdf' })).toBeTruthy()
    fireEvent.keyDown(box, { key: 'Enter' })
    await waitFor(() =>
      expect(stub.turns).toEqual([{ chatId: CHAT_A, text: 'Summarize', sourceIds: [SOURCE_A] }]),
    )
    expect(router.state.location.search).toEqual({})
  })
})
