import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { refreshAgentAuth } from '../src/lib/agent-auth'
import { setAgentAuthState } from '../src/lib/agent-auth/state'
import { Chat } from '../src/routes/chat'

/**
 * Projects GUI seam (ticket #92): stub the typed `hc` client at global
 * `fetch` and exercise folder sidebar, create preview → create, Goal & path,
 * project new-chat, and confirmed project delete against the Chat route.
 */

const PROJECT_A = '660e8400-e29b-41d4-a716-446655440010'
const PROJECT_B = '660e8400-e29b-41d4-a716-446655440011'
const CHAT_STANDALONE = '550e8400-e29b-41d4-a716-446655440000'
const CHAT_NESTED = '550e8400-e29b-41d4-a716-446655440001'
const CHAT_NESTED_B = '550e8400-e29b-41d4-a716-446655440002'
const CHAT_CREATED = '550e8400-e29b-41d4-a716-446655440003'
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

interface ChatRow {
  id: string
  title: string
  createdAt: number
  projectId?: string
  messages: Array<
    | { role: 'user'; text: string; createdAt: number }
    | {
        role: 'assistant'
        text: string
        createdAt: number
        provider: string
        account: string
        model: string
      }
  >
}

interface ProjectRow {
  id: string
  title: string
  goal: string
  path: string[]
  nextStep: string | null
  createdAt: number
  goalHistory: Array<{ goal: string; changedAt: number }>
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function emptyResponse(status: number): Response {
  return new Response(null, { status })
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

function installSidecar(options?: { chats?: ChatRow[]; projects?: ProjectRow[] }) {
  const store = new Map<string, ChatRow>(
    (options?.chats ?? []).map((chat) => [chat.id, structuredClone(chat)]),
  )
  const projects = new Map<string, ProjectRow>(
    (options?.projects ?? []).map((project) => [project.id, structuredClone(project)]),
  )
  const posts: Array<{ method: string; path: string; body: unknown }> = []

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = pathOf(input)
    const method = methodOf(input, init)
    const parsed = bodyOf(input, init)

    if (path === '/auth/status' && method === 'GET') {
      return jsonResponse({ accounts: [ACCOUNT], reLogin: [], selection: SELECTION })
    }
    if (path === '/auth/providers' && method === 'GET') {
      return jsonResponse({
        providers: [{ id: 'anthropic', name: 'Claude', authTypes: ['oauth', 'api_key'] }],
      })
    }
    if (path === '/auth/models' && method === 'GET') {
      return jsonResponse({
        providers: [
          {
            provider: 'anthropic',
            models: [{ id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5' }],
          },
        ],
      })
    }

    if (path === '/chats' && method === 'GET') {
      const chats = [...store.values()]
        .map(({ id, title, createdAt, projectId }) =>
          projectId === undefined ? { id, title, createdAt } : { id, title, createdAt, projectId },
        )
        .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id))
      return jsonResponse({ chats })
    }

    if (path === '/chats' && method === 'POST') {
      posts.push({ method, path, body: parsed })
      const created: ChatRow = {
        id: CHAT_CREATED,
        title: '',
        createdAt: CREATED_AT + 50,
        messages: [],
      }
      store.set(created.id, created)
      return jsonResponse(
        { id: created.id, title: created.title, createdAt: created.createdAt },
        201,
      )
    }

    const chatMatch = /^\/chats\/([^/]+)$/.exec(path)
    if (chatMatch) {
      const chatId = chatMatch[1]!
      const row = store.get(chatId)
      if (method === 'GET') {
        if (!row) {
          return jsonResponse({ error: 'chat not found' }, 404)
        }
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
      if (method === 'DELETE') {
        posts.push({ method, path, body: parsed })
        if (!row) {
          return jsonResponse({ error: 'chat not found' }, 404)
        }
        store.delete(chatId)
        return emptyResponse(204)
      }
    }

    const practiceMatch = /^\/chats\/([^/]+)\/practice$/.exec(path)
    if (practiceMatch && method === 'GET') {
      return jsonResponse({ problem: null })
    }

    if (path === '/projects' && method === 'GET') {
      return jsonResponse({ projects: [...projects.values()] })
    }

    if (path === '/projects/draft' && method === 'POST') {
      posts.push({ method, path, body: parsed })
      const body = parsed as { goal?: string; title?: string }
      const goal = typeof body.goal === 'string' ? body.goal : ''
      return jsonResponse({
        title: body.title?.trim() || goal.slice(0, 40) || 'Draft project',
        goal,
        path: ['Trace the write', 'Compare replicas', 'Try a fresh case'],
        nextStep: 'Bring one concrete example into the first chat.',
      })
    }

    if (path === '/projects' && method === 'POST') {
      posts.push({ method, path, body: parsed })
      const plan = parsed as {
        title: string
        goal: string
        path: string[]
        nextStep: string | null
      }
      const created: ProjectRow = {
        id: PROJECT_B,
        title: plan.title,
        goal: plan.goal,
        path: plan.path,
        nextStep: plan.nextStep,
        createdAt: CREATED_AT + 20,
        goalHistory: [{ goal: plan.goal, changedAt: CREATED_AT + 20 }],
      }
      projects.set(created.id, created)
      return jsonResponse(created, 201)
    }

    const projectChatMatch = /^\/projects\/([^/]+)\/chats$/.exec(path)
    if (projectChatMatch && method === 'POST') {
      const projectId = projectChatMatch[1]!
      posts.push({ method, path, body: parsed })
      if (!projects.has(projectId)) {
        return jsonResponse({ error: 'project not found' }, 404)
      }
      const created: ChatRow = {
        id: CHAT_CREATED,
        title: '',
        createdAt: CREATED_AT + 60,
        projectId,
        messages: [],
      }
      store.set(created.id, created)
      return jsonResponse(
        {
          id: created.id,
          title: created.title,
          createdAt: created.createdAt,
          projectId,
        },
        201,
      )
    }

    const projectMatch = /^\/projects\/([^/]+)$/.exec(path)
    if (projectMatch) {
      const projectId = projectMatch[1]!
      const row = projects.get(projectId)
      if (method === 'PATCH') {
        posts.push({ method, path, body: parsed })
        if (!row) {
          return jsonResponse({ error: 'project not found' }, 404)
        }
        const plan = parsed as {
          title: string
          goal: string
          path: string[]
          nextStep: string | null
        }
        const goalHistory =
          plan.goal !== row.goal
            ? [...row.goalHistory, { goal: plan.goal, changedAt: CREATED_AT + 100 }]
            : row.goalHistory
        const updated: ProjectRow = {
          ...row,
          title: plan.title,
          goal: plan.goal,
          path: plan.path,
          nextStep: plan.nextStep,
          goalHistory,
        }
        projects.set(projectId, updated)
        return jsonResponse(updated)
      }
      if (method === 'DELETE') {
        posts.push({ method, path, body: parsed })
        if (!row) {
          return jsonResponse({ error: 'project not found' }, 404)
        }
        projects.delete(projectId)
        for (const [chatId, chat] of store) {
          if (chat.projectId === projectId) {
            store.delete(chatId)
          }
        }
        return emptyResponse(204)
      }
    }

    if (path === '/chat' && method === 'POST') {
      posts.push({ method, path, body: parsed })
      const frame =
        'event: done\ndata: {"text":"ok","provider":"anthropic","account":"acct-1","model":"claude-sonnet-4-5"}\n\n'
      return new Response(frame, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      })
    }

    return jsonResponse({ error: `unhandled ${method} ${path}` }, 500)
  })

  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, posts, store, projects }
}

async function bootstrapAuth(): Promise<void> {
  await refreshAgentAuth()
}

const seedProjects: ProjectRow[] = [
  {
    id: PROJECT_A,
    title: 'Stale reads',
    goal: 'Diagnose stale reads across replicated systems',
    path: ['Trace the write', 'Compare replicas'],
    nextStep: 'Open the first chat with one incident.',
    createdAt: CREATED_AT,
    goalHistory: [
      { goal: 'Diagnose stale reads across replicated systems', changedAt: CREATED_AT },
    ],
  },
]

const seedChats: ChatRow[] = [
  {
    id: CHAT_STANDALONE,
    title: 'Why did the replica return stale data?',
    createdAt: CREATED_AT,
    messages: [],
  },
  {
    id: CHAT_NESTED,
    title: 'Diagnose replica lag',
    createdAt: CREATED_AT + 1,
    projectId: PROJECT_A,
    messages: [{ role: 'user', text: 'How does lag show up?', createdAt: CREATED_AT + 1 }],
  },
  {
    id: CHAT_NESTED_B,
    title: 'Compare read guarantees',
    createdAt: CREATED_AT + 2,
    projectId: PROJECT_A,
    messages: [],
  },
]

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
})

describe('Projects sidebar and dialog', () => {
  beforeEach(() => {
    setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
  })

  it('lists project folders with nested chats and standalone separately', async () => {
    installSidecar({ chats: seedChats, projects: seedProjects })
    await bootstrapAuth()
    render(<Chat />)

    const sidebar = await screen.findByRole('complementary', { name: 'Chats' })
    const projects = within(sidebar).getByRole('region', { name: 'Projects' })
    expect(within(projects).getByText('Stale reads')).toBeTruthy()
    const nested = within(projects).getByRole('list', { name: 'Chats in Stale reads' })
    expect(within(nested).getByRole('button', { name: 'Diagnose replica lag' })).toBeTruthy()
    expect(within(nested).getByRole('button', { name: 'Compare read guarantees' })).toBeTruthy()

    const standalone = within(sidebar).getByRole('region', { name: 'Standalone chats' })
    expect(
      within(standalone).getByRole('button', {
        name: 'Why did the replica return stale data?',
      }),
    ).toBeTruthy()
    expect(within(standalone).queryByRole('button', { name: 'Diagnose replica lag' })).toBeNull()
  })

  it('project new-chat shortcut posts under the project', async () => {
    const stub = installSidecar({ chats: seedChats, projects: seedProjects })
    await bootstrapAuth()
    render(<Chat />)

    const sidebar = await screen.findByRole('complementary', { name: 'Chats' })
    fireEvent.click(within(sidebar).getByRole('button', { name: 'New chat in Stale reads' }))

    await waitFor(() => {
      expect(
        stub.posts.some(
          (entry) => entry.method === 'POST' && entry.path === `/projects/${PROJECT_A}/chats`,
        ),
      ).toBe(true)
    })

    await waitFor(() => {
      const nested = within(sidebar).getByRole('list', { name: 'Chats in Stale reads' })
      expect(
        within(nested).getByRole('button', { name: 'Untitled chat' }).getAttribute('aria-current'),
      ).toBe('true')
    })
  })

  it('create project drafts a plan then posts the reviewed plan on confirm', async () => {
    const stub = installSidecar({ chats: seedChats, projects: seedProjects })
    await bootstrapAuth()
    render(<Chat />)

    const sidebar = await screen.findByRole('complementary', { name: 'Chats' })
    fireEvent.click(within(sidebar).getByRole('button', { name: 'Create Project' }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'Create Project' })).toBeTruthy()

    fireEvent.change(within(dialog).getByLabelText('Learning goal'), {
      target: { value: 'Explain sequential scans in Postgres' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Draft a plan' }))

    await waitFor(() => {
      expect(
        stub.posts.some((entry) => entry.method === 'POST' && entry.path === '/projects/draft'),
      ).toBe(true)
      expect(within(dialog).getByLabelText('Project name')).toBeTruthy()
    })

    const name = within(dialog).getByLabelText('Project name') as HTMLInputElement
    const goal = within(dialog).getByLabelText('Learning goal') as HTMLTextAreaElement
    const path = within(dialog).getByLabelText(/Suggested path/) as HTMLTextAreaElement
    expect(name.value.length).toBeGreaterThan(0)
    expect(goal.value).toContain('Explain sequential scans')
    expect(path.value).toContain('Trace the write')

    fireEvent.change(path, {
      target: { value: 'Read EXPLAIN\nCheck row estimates' },
    })
    fireEvent.change(name, { target: { value: 'Postgres plans' } })

    fireEvent.click(within(dialog).getByRole('button', { name: 'Create Project' }))

    await waitFor(() => {
      const create = stub.posts.find(
        (entry) => entry.method === 'POST' && entry.path === '/projects',
      )
      expect(create?.body).toEqual({
        title: 'Postgres plans',
        goal: 'Explain sequential scans in Postgres',
        path: ['Read EXPLAIN', 'Check row estimates'],
        nextStep: 'Bring one concrete example into the first chat.',
      })
    })

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(within(sidebar).getByText('Postgres plans')).toBeTruthy()
    })
  })

  it('Goal & path edits patch the project; skip suggestion keeps prior path and next step', async () => {
    const stub = installSidecar({ chats: seedChats, projects: seedProjects })
    await bootstrapAuth()
    render(<Chat />)

    const sidebar = await screen.findByRole('complementary', { name: 'Chats' })
    fireEvent.click(within(sidebar).getByRole('button', { name: 'Actions for Stale reads' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Goal & path' }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'Goal & path' })).toBeTruthy()

    const pathBefore = (within(dialog).getByLabelText(/Suggested path/) as HTMLTextAreaElement)
      .value
    const nextBefore = (within(dialog).getByLabelText(/Suggested next step/) as HTMLTextAreaElement)
      .value
    fireEvent.change(within(dialog).getByLabelText('Learning goal'), {
      target: { value: 'Choose a mitigation that preserves read-your-writes' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Suggest path update' }))

    await waitFor(() => {
      const draft = stub.posts.find(
        (entry) => entry.method === 'POST' && entry.path === '/projects/draft',
      )
      expect(draft).toBeTruthy()
      const body = draft?.body
      expect(
        body !== null &&
          typeof body === 'object' &&
          'goal' in body &&
          body.goal === 'Choose a mitigation that preserves read-your-writes',
      ).toBe(true)
      expect(
        (within(dialog).getByLabelText(/Suggested path/) as HTMLTextAreaElement).value,
      ).not.toBe(pathBefore)
      expect(
        (within(dialog).getByLabelText(/Suggested next step/) as HTMLTextAreaElement).value,
      ).not.toBe(nextBefore)
    })

    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep current path' }))
    expect((within(dialog).getByLabelText(/Suggested path/) as HTMLTextAreaElement).value).toBe(
      pathBefore,
    )
    expect(
      (within(dialog).getByLabelText(/Suggested next step/) as HTMLTextAreaElement).value,
    ).toBe(nextBefore)

    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      const patch = stub.posts.find(
        (entry) => entry.method === 'PATCH' && entry.path === `/projects/${PROJECT_A}`,
      )
      expect(patch?.body).toEqual({
        title: 'Stale reads',
        goal: 'Choose a mitigation that preserves read-your-writes',
        path: ['Trace the write', 'Compare replicas'],
        nextStep: 'Open the first chat with one incident.',
      })
    })
  })

  it('confirmed project delete removes the folder and nested chats', async () => {
    const stub = installSidecar({ chats: seedChats, projects: seedProjects })
    await bootstrapAuth()
    render(<Chat />)

    const sidebar = await screen.findByRole('complementary', { name: 'Chats' })
    fireEvent.click(within(sidebar).getByRole('button', { name: 'Actions for Stale reads' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))

    const confirm = await screen.findByRole('alertdialog')
    expect(within(confirm).getByRole('button', { name: 'Delete project' })).toBeTruthy()
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }))

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
    expect(within(sidebar).getByText('Stale reads')).toBeTruthy()
    expect(
      stub.posts.some(
        (entry) => entry.method === 'DELETE' && entry.path === `/projects/${PROJECT_A}`,
      ),
    ).toBe(false)

    fireEvent.click(within(sidebar).getByRole('button', { name: 'Actions for Stale reads' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Delete project',
      }),
    )

    await waitFor(() => {
      expect(within(sidebar).queryByText('Stale reads')).toBeNull()
      expect(within(sidebar).queryByRole('button', { name: 'Diagnose replica lag' })).toBeNull()
    })
    expect(
      stub.posts.some(
        (entry) => entry.method === 'DELETE' && entry.path === `/projects/${PROJECT_A}`,
      ),
    ).toBe(true)
  })
})
