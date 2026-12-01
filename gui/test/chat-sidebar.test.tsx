import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { refreshAgentAuth } from '../src/lib/agent-auth'
import { setAgentAuthState } from '../src/lib/agent-auth/state'
import { Chat } from '../src/routes/chat'

/**
 * Chat sidebar component seam (ticket #85): stub the typed `hc` client at
 * global `fetch` (auth bootstrap + /chats + optional /chat) and exercise
 * create / open / confirmed-delete against the exported Chat route UI.
 */

const CHAT_A = '550e8400-e29b-41d4-a716-446655440000'
const CHAT_B = '550e8400-e29b-41d4-a716-446655440001'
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

function installSidecar(options?: {
  accounts?: (typeof ACCOUNT)[]
  reLogin?: Array<{ provider: string; cause: string; email?: string; orgName?: string }>
  selection?: typeof SELECTION | null
  chats?: ChatRow[]
  /** Chat ids whose GET detail fails with 404 even when listed. */
  failGetIds?: string[]
  /**
   * Optional /chat POST body factory. Default is an immediate terminal done.
   * Return a Response (e.g. delayed SSE) to control stream timing.
   */
  chatResponse?: (body: unknown) => Response | Promise<Response>
}) {
  const accounts = options?.accounts ?? [ACCOUNT]
  const reLogin = options?.reLogin ?? []
  const selection = options?.selection === undefined ? SELECTION : options.selection
  const failGetIds = new Set(options?.failGetIds ?? [])
  const store = new Map<string, ChatRow>(
    (options?.chats ?? []).map((chat) => [chat.id, structuredClone(chat)]),
  )
  const posts: Array<{ method: string; path: string; body: unknown }> = []

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = pathOf(input)
    const method = methodOf(input, init)
    const parsed = bodyOf(input, init)

    if (path === '/auth/status' && method === 'GET') {
      return jsonResponse({ accounts, reLogin, selection })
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

    if (path === '/projects' && method === 'GET') {
      return jsonResponse({ projects: [] })
    }

    if (method === 'GET' && /^\/chats\/[^/]+\/practice$/u.test(path)) {
      return jsonResponse({ problem: null })
    }

    if (path === '/chats' && method === 'GET') {
      const chats = [...store.values()]
        .map(({ id, title, createdAt }) => ({ id, title, createdAt }))
        .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id))
      return jsonResponse({ chats })
    }

    if (path === '/chats' && method === 'POST') {
      posts.push({ method, path, body: parsed })
      // Empty wire title: UI should fall back to "Untitled chat".
      const created: ChatRow = {
        id: CHAT_B,
        title: '',
        createdAt: CREATED_AT + 10,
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
        if (!row || failGetIds.has(chatId)) {
          return jsonResponse({ error: 'chat not found' }, 404)
        }
        return jsonResponse({
          chat: { id: row.id, title: row.title, createdAt: row.createdAt },
          messages: row.messages,
        })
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

    if (path === '/chat' && method === 'POST') {
      posts.push({ method, path, body: parsed })
      if (options?.chatResponse) {
        return await options.chatResponse(parsed)
      }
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

  return { fetchMock, posts, store }
}

async function bootstrapAuth(): Promise<void> {
  await refreshAgentAuth()
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
})

describe('Chat sidebar', () => {
  beforeEach(() => {
    setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
  })

  it('lists chats and opens one to show server history', async () => {
    installSidecar({
      chats: [
        {
          id: CHAT_A,
          title: 'Planning notes',
          createdAt: CREATED_AT,
          messages: [
            { role: 'user', text: 'What is next?', createdAt: CREATED_AT },
            {
              role: 'assistant',
              text: 'Ship the sidebar.',
              createdAt: CREATED_AT + 1,
              provider: 'anthropic',
              account: 'acct-1',
              model: 'claude-sonnet-4-5',
            },
          ],
        },
      ],
    })
    await bootstrapAuth()

    render(<Chat />)

    const sidebar = await screen.findByRole('complementary', { name: 'Chats' })
    expect(within(sidebar).getByRole('button', { name: 'New chat' })).toBeTruthy()
    expect(within(sidebar).getByRole('button', { name: 'Planning notes' })).toBeTruthy()

    fireEvent.click(within(sidebar).getByRole('button', { name: 'Planning notes' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Conversation')).toBeTruthy()
      expect(screen.getByText('What is next?')).toBeTruthy()
      expect(screen.getByText('Ship the sidebar.')).toBeTruthy()
    })
  })

  it('creates a chat and selects it', async () => {
    const stub = installSidecar({ chats: [] })
    await bootstrapAuth()

    render(<Chat />)

    const sidebar = await screen.findByRole('complementary', { name: 'Chats' })
    fireEvent.click(within(sidebar).getByRole('button', { name: 'New chat' }))

    await waitFor(() => {
      expect(stub.posts.some((entry) => entry.method === 'POST' && entry.path === '/chats')).toBe(
        true,
      )
      const created = within(sidebar).getByRole('button', { name: 'Untitled chat' })
      expect(created.getAttribute('aria-current')).toBe('true')
      expect(screen.queryByText('Select a chat or create a new one.')).toBeNull()
      expect(screen.getByRole('textbox', { name: 'Message' })).toBeTruthy()
    })
  })

  it('cancel leaves the chat; confirm removes it', async () => {
    const stub = installSidecar({
      chats: [
        {
          id: CHAT_A,
          title: 'Planning notes',
          createdAt: CREATED_AT,
          messages: [],
        },
      ],
    })
    await bootstrapAuth()

    render(<Chat />)

    const sidebar = await screen.findByRole('complementary', { name: 'Chats' })
    fireEvent.click(within(sidebar).getByRole('button', { name: 'Delete Planning notes' }))

    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByRole('button', { name: 'Delete chat' })).toBeTruthy()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
    expect(within(sidebar).getByRole('button', { name: 'Planning notes' })).toBeTruthy()
    expect(
      stub.posts.some((entry) => entry.method === 'DELETE' && entry.path === `/chats/${CHAT_A}`),
    ).toBe(false)

    fireEvent.click(within(sidebar).getByRole('button', { name: 'Delete Planning notes' }))
    const confirmDialog = await screen.findByRole('alertdialog')
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Delete chat' }))

    await waitFor(() => {
      expect(within(sidebar).queryByRole('button', { name: 'Planning notes' })).toBeNull()
    })
    expect(
      stub.posts.some((entry) => entry.method === 'DELETE' && entry.path === `/chats/${CHAT_A}`),
    ).toBe(true)
  })

  it('send posts exact chatId and text', async () => {
    const stub = installSidecar({
      chats: [
        {
          id: CHAT_A,
          title: 'Planning notes',
          createdAt: CREATED_AT,
          messages: [],
        },
      ],
    })
    await bootstrapAuth()

    render(<Chat />)

    const sidebar = await screen.findByRole('complementary', { name: 'Chats' })
    fireEvent.click(within(sidebar).getByRole('button', { name: 'Planning notes' }))

    const box = await screen.findByRole('textbox', { name: 'Message' })
    fireEvent.change(box, { target: { value: 'Persist this turn' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => {
      const chatPost = stub.posts.find((entry) => entry.path === '/chat' && entry.method === 'POST')
      expect(chatPost?.body).toEqual({ chatId: CHAT_A, text: 'Persist this turn' })
    })
  })

  it('keeps a next draft typed while the first turn streams to a delayed done', async () => {
    const encoder = new TextEncoder()
    const { promise: doneGate, resolve: releaseDone } = Promise.withResolvers<void>()

    const stub = installSidecar({
      chats: [
        {
          id: CHAT_A,
          title: 'Planning notes',
          createdAt: CREATED_AT,
          messages: [],
        },
      ],
      chatResponse: () =>
        new Response(
          new ReadableStream<Uint8Array>({
            async start(controller) {
              controller.enqueue(encoder.encode('event: delta\ndata: {"text":"partial"}\n\n'))
              await doneGate
              stub.store.get(CHAT_A)?.messages.push(
                { role: 'user', text: 'First turn', createdAt: CREATED_AT },
                {
                  role: 'assistant',
                  text: 'first reply',
                  createdAt: CREATED_AT + 1,
                  ...SELECTION,
                },
              )
              controller.enqueue(
                encoder.encode(
                  'event: done\ndata: {"text":"first reply","provider":"anthropic","account":"acct-1","model":"claude-sonnet-4-5"}\n\n',
                ),
              )
              controller.close()
            },
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          },
        ),
    })
    await bootstrapAuth()

    render(<Chat />)

    const sidebar = await screen.findByRole('complementary', { name: 'Chats' })
    fireEvent.click(within(sidebar).getByRole('button', { name: 'Planning notes' }))

    const box = await screen.findByRole('textbox', { name: 'Message' })
    fireEvent.change(box, { target: { value: 'First turn' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => {
      expect(screen.getByText('partial')).toBeTruthy()
    })

    fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), {
      target: { value: 'Typed during stream' },
    })
    expect((screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement).value).toBe(
      'Typed during stream',
    )

    releaseDone()

    await waitFor(() => {
      expect(screen.getByText('first reply')).toBeTruthy()
    })
    expect((screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement).value).toBe(
      'Typed during stream',
    )
  })

  it('failed open after turn failure shows CRUD alert without Retry resend', async () => {
    const stub = installSidecar({
      chats: [
        {
          id: CHAT_A,
          title: 'Planning notes',
          createdAt: CREATED_AT,
          messages: [],
        },
        {
          id: CHAT_B,
          title: 'Other thread',
          createdAt: CREATED_AT - 1,
          messages: [{ role: 'user', text: 'Other history', createdAt: CREATED_AT - 1 }],
        },
      ],
      failGetIds: [CHAT_B],
      chatResponse: () =>
        new Response('event: error\ndata: {"message":"provider blew up"}\n\n', {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
    })
    await bootstrapAuth()

    render(<Chat />)

    const sidebar = await screen.findByRole('complementary', { name: 'Chats' })
    fireEvent.click(within(sidebar).getByRole('button', { name: 'Planning notes' }))

    const box = await screen.findByRole('textbox', { name: 'Message' })
    fireEvent.change(box, { target: { value: 'Will fail' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeTruthy()
      expect(screen.getByText('provider blew up')).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
    })

    const chatPostsBeforeOpen = stub.posts.filter(
      (entry) => entry.path === '/chat' && entry.method === 'POST',
    ).length

    fireEvent.click(within(sidebar).getByRole('button', { name: 'Other thread' }))

    await waitFor(() => {
      expect(screen.getByText('chat not found')).toBeTruthy()
    })

    const alerts = screen.getAllByRole('alert')
    const crudAlert = alerts.find((node) => node.textContent?.includes('chat not found'))
    const turnAlert = alerts.find((node) => node.textContent?.includes('provider blew up'))
    expect(crudAlert).toBeTruthy()
    expect(turnAlert).toBeTruthy()
    // Navigation CRUD error is its own alert with no Retry control.
    expect(within(crudAlert!).queryByRole('button', { name: 'Retry' })).toBeNull()
    // Prior turn failure keeps Retry attributable to that message only.
    expect(within(turnAlert!).getByRole('button', { name: 'Retry' })).toBeTruthy()
    expect(
      stub.posts.filter((entry) => entry.path === '/chat' && entry.method === 'POST'),
    ).toHaveLength(chatPostsBeforeOpen)

    // Still on the original chat; open did not switch selection.
    expect(
      within(sidebar).getByRole('button', { name: 'Planning notes' }).getAttribute('aria-current'),
    ).toBe('true')
  })
})

describe('Chat auth re-login prompt', () => {
  it('keeps sidebar readable with reLogin and no accounts; composer omitted', async () => {
    installSidecar({
      accounts: [],
      selection: null,
      reLogin: [{ provider: 'anthropic', cause: 'refresh_failed', email: 'learner@example.com' }],
      chats: [
        {
          id: CHAT_A,
          title: 'Planning notes',
          createdAt: CREATED_AT,
          messages: [
            { role: 'user', text: 'Still here after sign-out', createdAt: CREATED_AT },
            {
              role: 'assistant',
              text: 'History is sidecar-owned.',
              createdAt: CREATED_AT + 1,
              provider: 'anthropic',
              account: 'acct-1',
              model: 'claude-sonnet-4-5',
            },
          ],
        },
      ],
    })
    await bootstrapAuth()

    render(<Chat />)

    const section = await screen.findByRole('region', {
      name: 'Accounts that need sign-in',
    })
    expect(within(section).getByRole('button', { name: 'Sign in again to Claude' })).toBeTruthy()

    const sidebar = await screen.findByRole('complementary', { name: 'Chats' })
    expect(within(sidebar).getByRole('button', { name: 'Planning notes' })).toBeTruthy()

    fireEvent.click(within(sidebar).getByRole('button', { name: 'Planning notes' }))

    await waitFor(() => {
      expect(screen.getByText('Still here after sign-out')).toBeTruthy()
      expect(screen.getByText('History is sidecar-owned.')).toBeTruthy()
    })

    // No provider account/selection: composer is omitted entirely (not merely disabled).
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Message' })).toBeNull()
  })
})
