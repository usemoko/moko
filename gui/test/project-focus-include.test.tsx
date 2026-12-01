import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { ProjectDialog } from '../src/components/project-dialog'
import { refreshAgentAuth } from '../src/lib/agent-auth'
import { setAgentAuthState } from '../src/lib/agent-auth/state'
import { Chat } from '../src/routes/chat'

/**
 * GUI (#93): creation dialog from a Standalone chat requires an explicit
 * include choice; sidebar-global create does not. Fetch-boundary coverage for
 * Start Project → includeChatId on POST /projects.
 */

const PROJECT_A = '660e8400-e29b-41d4-a716-446655440010'
const CHAT_STANDALONE = '550e8400-e29b-41d4-a716-446655440000'
const CREATED_AT = 1_700_000_000_000

const ACCOUNT = {
  provider: 'anthropic',
  type: 'oauth' as const,
  key: 'acct-1',
  email: 'learner@example.com',
}

const SELECTION = {
  provider: 'anthropic',
  account: 'acct-1',
  model: 'claude-sonnet-4-5',
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  setAgentAuthState({ status: 'logged-out' })
})

beforeEach(() => {
  setAgentAuthState({ status: 'logged-out' })
})

describe('ProjectDialog include choice', () => {
  it('requires include or exclude before create when opened from a Standalone chat', async () => {
    const onSave = vi.fn(async () => undefined)
    const onDraft = vi.fn(async () => ({
      title: 'Stale reads',
      goal: 'Diagnose stale reads',
      path: ['quorum'],
      nextStep: 'Sketch two replicas',
    }))

    render(
      <ProjectDialog
        includeFromChat={{ id: '550e8400-e29b-41d4-a716-446655440000', title: 'Quorum chat' }}
        onClose={() => undefined}
        onDraft={onDraft}
        onSave={onSave}
      />,
    )

    fireEvent.change(screen.getByLabelText('Learning goal'), {
      target: { value: 'Diagnose stale reads' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Draft a plan' }))
    const create = await screen.findByRole('button', { name: 'Create Project' })
    expect(create).toHaveProperty('disabled', true)

    fireEvent.click(screen.getByLabelText('Include this chat'))
    expect(create).toHaveProperty('disabled', false)

    fireEvent.click(create)
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Stale reads',
        goal: 'Diagnose stale reads',
      }),
      { includeChatId: '550e8400-e29b-41d4-a716-446655440000' },
    )
  })

  it('omits includeChatId when the learner starts without the chat', async () => {
    const onSave = vi.fn(async () => undefined)
    const onDraft = vi.fn(async () => ({
      title: 'Stale reads',
      goal: 'Diagnose stale reads',
      path: ['quorum'],
      nextStep: 'Sketch two replicas',
    }))

    render(
      <ProjectDialog
        includeFromChat={{ id: '550e8400-e29b-41d4-a716-446655440000', title: 'Quorum chat' }}
        onClose={() => undefined}
        onDraft={onDraft}
        onSave={onSave}
      />,
    )

    fireEvent.change(screen.getByLabelText('Learning goal'), {
      target: { value: 'Diagnose stale reads' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Draft a plan' }))
    await screen.findByRole('button', { name: 'Create Project' })
    fireEvent.click(screen.getByLabelText('Start without this chat'))
    fireEvent.click(screen.getByRole('button', { name: 'Create Project' }))
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ goal: 'Diagnose stale reads' }),
      undefined,
    )
  })

  it('hides include choice for sidebar-global create', async () => {
    const onSave = vi.fn(async () => undefined)
    const onDraft = vi.fn(async () => ({
      title: 'Stale reads',
      goal: 'Diagnose stale reads',
      path: ['quorum'],
      nextStep: null,
    }))

    render(<ProjectDialog onClose={() => undefined} onDraft={onDraft} onSave={onSave} />)

    fireEvent.change(screen.getByLabelText('Learning goal'), {
      target: { value: 'Diagnose stale reads' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Draft a plan' }))
    await screen.findByRole('button', { name: 'Create Project' })
    expect(screen.queryByLabelText('Include this chat')).toBeNull()
    expect(screen.getByRole('button', { name: 'Create Project' })).toHaveProperty('disabled', false)
  })
})

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function pathOf(input: RequestInfo | URL): string {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  return new URL(raw, 'http://127.0.0.1:8788').pathname
}

function methodOf(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) {
    return init.method.toUpperCase()
  }
  if (typeof input === 'object' && input !== null && 'method' in input && input.method) {
    return String(input.method).toUpperCase()
  }
  return 'GET'
}

function bodyOf(input: RequestInfo | URL, init?: RequestInit): unknown {
  const rawBody =
    init?.body ??
    (typeof input === 'object' && input !== null && 'body' in input ? input.body : undefined)
  if (rawBody == null || rawBody === '') {
    return undefined
  }
  const text =
    typeof rawBody === 'string'
      ? rawBody
      : rawBody instanceof ArrayBuffer
        ? new TextDecoder().decode(rawBody)
        : String(rawBody)
  return JSON.parse(text) as unknown
}

function installIncludeSidecar() {
  const posts: Array<{ method: string; path: string; body: unknown }> = []
  const chats = new Map([
    [
      CHAT_STANDALONE,
      {
        id: CHAT_STANDALONE,
        title: 'Quorum chat',
        createdAt: CREATED_AT,
        messages: [] as Array<{ role: 'user'; text: string; createdAt: number }>,
        projectId: undefined as string | undefined,
      },
    ],
  ])
  const projects = new Map([
    [
      PROJECT_A,
      {
        id: PROJECT_A,
        title: 'Existing',
        goal: 'g',
        path: [] as string[],
        nextStep: null as string | null,
        createdAt: CREATED_AT,
        goalHistory: [{ goal: 'g', changedAt: CREATED_AT }],
      },
    ],
  ])

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = pathOf(input)
    const method = methodOf(input, init)
    const parsed = bodyOf(input, init)

    if (path === '/auth/status' && method === 'GET') {
      return jsonResponse({ accounts: [ACCOUNT], reLogin: [], selection: SELECTION })
    }
    if (path === '/auth/providers' && method === 'GET') {
      return jsonResponse({
        providers: [{ id: 'anthropic', name: 'Anthropic', authTypes: ['oauth'] }],
      })
    }
    if (path === '/chats' && method === 'GET') {
      return jsonResponse({
        chats: [...chats.values()].map(({ id, title, createdAt, projectId }) =>
          projectId === undefined ? { id, title, createdAt } : { id, title, createdAt, projectId },
        ),
      })
    }
    if (path === `/chats/${CHAT_STANDALONE}` && method === 'GET') {
      const row = chats.get(CHAT_STANDALONE)!
      const chat =
        row.projectId === undefined
          ? { id: row.id, title: row.title, createdAt: row.createdAt }
          : {
              id: row.id,
              title: row.title,
              createdAt: row.createdAt,
              projectId: row.projectId,
            }
      return jsonResponse({ chat, messages: row.messages })
    }
    if (path === `/chats/${CHAT_STANDALONE}/practice` && method === 'GET') {
      return jsonResponse({ problem: null })
    }
    if (path === '/projects' && method === 'GET') {
      return jsonResponse({ projects: [...projects.values()] })
    }
    if (path === '/projects/draft' && method === 'POST') {
      posts.push({ method, path, body: parsed })
      const body = parsed as { goal?: string; title?: string }
      return jsonResponse({
        title: body.title?.trim() || 'Draft project',
        goal: body.goal ?? '',
        path: ['Step one'],
        nextStep: 'Next',
      })
    }
    if (path === '/projects' && method === 'POST') {
      posts.push({ method, path, body: parsed })
      const body = parsed as {
        title: string
        goal: string
        path: string[]
        nextStep: string | null
        includeChatId?: string
      }
      const created = {
        id: '660e8400-e29b-41d4-a716-446655440099',
        title: body.title,
        goal: body.goal,
        path: body.path,
        nextStep: body.nextStep,
        createdAt: CREATED_AT + 1,
        goalHistory: [{ goal: body.goal, changedAt: CREATED_AT + 1 }],
      }
      projects.set(created.id, created)
      if (body.includeChatId !== undefined) {
        const row = chats.get(body.includeChatId)
        if (row) {
          row.projectId = created.id
        }
      }
      return jsonResponse(created, 201)
    }
    return jsonResponse({ error: `unhandled ${method} ${path}` }, 500)
  })

  vi.stubGlobal('fetch', fetchMock)
  return { posts }
}

async function bootstrapAuth() {
  setAgentAuthState({
    status: 'logged-in',
    accounts: [ACCOUNT],
    reLogin: [],
    selection: SELECTION,
  })
  await refreshAgentAuth()
}

describe('Chat Start Project include at fetch boundary', () => {
  it('sidebar Create Project omits include UI even with a Standalone chat selected', async () => {
    installIncludeSidecar()
    await bootstrapAuth()
    render(<Chat />)

    const sidebar = await screen.findByRole('complementary', { name: 'Chats' })
    fireEvent.click(within(sidebar).getByRole('button', { name: 'Quorum chat' }))
    await screen.findByRole('button', { name: 'Start Project' })

    fireEvent.click(within(sidebar).getByRole('button', { name: 'Create Project' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByLabelText('Include this chat')).toBeNull()
  })

  it('Start Project posts includeChatId when the learner includes the chat', async () => {
    const stub = installIncludeSidecar()
    await bootstrapAuth()
    render(<Chat />)

    const sidebar = await screen.findByRole('complementary', { name: 'Chats' })
    fireEvent.click(within(sidebar).getByRole('button', { name: 'Quorum chat' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Start Project' }))

    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Learning goal'), {
      target: { value: 'Diagnose stale reads' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Draft a plan' }))
    await within(dialog).findByRole('button', { name: 'Create Project' })
    fireEvent.click(within(dialog).getByLabelText('Include this chat'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create Project' }))

    await waitFor(() => {
      const create = stub.posts.find(
        (entry) => entry.method === 'POST' && entry.path === '/projects',
      )
      expect(create?.body).toEqual(
        expect.objectContaining({
          goal: 'Diagnose stale reads',
          includeChatId: CHAT_STANDALONE,
        }),
      )
    })
  })
})
