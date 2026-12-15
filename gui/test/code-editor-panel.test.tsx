import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { refreshAgentAuth } from '../src/lib/agent-auth'
import { setAgentAuthState } from '../src/lib/agent-auth/state'
import {
  authModelsResponse,
  authProvidersResponse,
  authStatusResponse,
  CREATED_AT,
  jsonResponse,
  OPENAI_OAUTH,
  SELECTION_OPENAI,
  sseFrame,
  sseResponse,
} from './grounded-chat-fixtures'
import { findMessageBox, renderApp } from './render-app'

const CHAT_ID = '550e8400-e29b-41d4-a716-446655440123'
const VERSION_ID = '990e8400-e29b-41d4-a716-446655440001'
const DRAFT_KEY = `moko.codeDraft.${CHAT_ID}`

const DRAFT = {
  name: 'two_sum.py',
  language: 'python',
  text: 'def two_sum(nums, target):\n    seen = {}\n',
}

interface Sidecar {
  messages: unknown[]
  chatPosts: Record<string, unknown>[]
  versions: Record<string, unknown>
}

function pathOf(input: RequestInfo | URL): string {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  return new URL(raw, 'http://127.0.0.1:8788').pathname
}

function commitTurn(sidecar: Sidecar, body: Record<string, unknown>): Response {
  sidecar.chatPosts.push(body)
  const uploads = (body.attachments ?? []) as Record<string, unknown>[]
  const reply = 'Let me look at line 2.'
  sidecar.messages.push(
    {
      role: 'user',
      text: body.text,
      createdAt: CREATED_AT + 1,
      attachments: uploads.map((upload) => ({
        ...upload,
        codeVersionId: VERSION_ID,
        version: 1,
      })),
    },
    {
      role: 'assistant',
      text: reply,
      createdAt: CREATED_AT + 2,
      ...SELECTION_OPENAI,
    },
  )
  return sseResponse(sseFrame('done', { text: reply, ...SELECTION_OPENAI }))
}

function route(sidecar: Sidecar, method: string, path: string, body: unknown): Response {
  if (path === '/auth/status') return authStatusResponse([OPENAI_OAUTH], SELECTION_OPENAI)
  if (path === '/auth/providers') return authProvidersResponse()
  if (path === '/auth/models') return authModelsResponse()
  if (path === '/projects') return jsonResponse({ projects: [] })
  const chat = { id: CHAT_ID, title: 'Two sum', createdAt: CREATED_AT, projectId: null }
  if (path === '/chats') return jsonResponse({ chats: [chat] })
  if (path === `/chats/${CHAT_ID}`) return jsonResponse({ chat, messages: sidecar.messages })
  if (path === `/chats/${CHAT_ID}/practice`) return jsonResponse({ problem: null })
  const version = /^\/chats\/[^/]+\/code-versions\/([^/]+)$/u.exec(path)?.[1]
  if (version !== undefined && sidecar.versions[version] !== undefined) {
    return jsonResponse(sidecar.versions[version])
  }
  if (method === 'POST' && path === '/chat') {
    return commitTurn(sidecar, body as Record<string, unknown>)
  }
  return jsonResponse({ error: `unhandled ${method} ${path}` }, 500)
}

function installSidecar(options: Partial<Sidecar> = {}): Sidecar {
  const sidecar: Sidecar = {
    messages: options.messages ?? [],
    chatPosts: [],
    versions: options.versions ?? {},
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const raw = init?.body
      const body = typeof raw === 'string' && raw !== '' ? JSON.parse(raw) : undefined
      return route(sidecar, (init?.method ?? 'GET').toUpperCase(), pathOf(input), body)
    }),
  )
  return sidecar
}

async function openChat(): Promise<HTMLTextAreaElement> {
  await refreshAgentAuth()
  renderApp(`/chat/${CHAT_ID}`)
  return findMessageBox()
}

function editorPanel(): HTMLElement {
  return screen.getByRole('complementary', { name: 'Code editor' })
}

function codeBox(panel: HTMLElement): HTMLElement {
  return within(panel).getByRole('textbox', { name: 'Code' })
}

function findCodeBox(panel: HTMLElement): Promise<HTMLElement> {
  return within(panel).findByRole('textbox', { name: 'Code' })
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
})

describe('Code editor panel (#177)', () => {
  it('swaps with the Teaching panel and keeps the draft', async () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(DRAFT))
    installSidecar({
      messages: [{ role: 'user', text: 'Help me with two sum', createdAt: CREATED_AT }],
    })
    await openChat()

    fireEvent.click(screen.getByRole('button', { name: 'Open code editor' }))
    const panel = await screen.findByRole('complementary', { name: 'Code editor' })
    expect((await findCodeBox(panel)).textContent).toContain('def two_sum(nums, target):')

    fireEvent.click(screen.getByRole('button', { name: 'Teaching' }))
    await screen.findByRole('complementary', { name: 'Teaching' })
    await waitFor(() =>
      expect(screen.queryByRole('complementary', { name: 'Code editor' })).toBeNull(),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Open code editor' }))
    await screen.findByRole('complementary', { name: 'Code editor' })
    await waitFor(() =>
      expect(screen.queryByRole('complementary', { name: 'Teaching' })).toBeNull(),
    )
    expect(codeBox(editorPanel()).textContent).toContain('seen = {}')
  })

  it('sends the code with the message text and shows it as a version chip', async () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(DRAFT))
    const sidecar = installSidecar()
    const messageBox = await openChat()

    fireEvent.click(screen.getByRole('button', { name: 'Open code editor' }))
    const panel = await screen.findByRole('complementary', { name: 'Code editor' })
    fireEvent.change(messageBox, { target: { value: 'Is my loop right?' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Send to chat' }))

    const chip = await screen.findByRole('button', { name: /two_sum\.py\s*· v1/u })
    expect(within(screen.getByRole('list', { name: 'Attachments' })).getByRole('button')).toBe(chip)
    expect(sidecar.chatPosts).toEqual([
      {
        chatId: CHAT_ID,
        text: 'Is my loop right?',
        attachments: [{ kind: 'code', ...DRAFT }],
      },
    ])
    expect(messageBox.value).toBe('')
    expect(codeBox(editorPanel()).textContent).toContain('seen = {}')
  })

  it('opens a sent version read-only from its chip and edits a copy into the draft', async () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...DRAFT, text: 'print("newer draft")\n' }))
    installSidecar({
      messages: [
        {
          role: 'user',
          text: 'First try',
          createdAt: CREATED_AT,
          attachments: [
            {
              kind: 'code',
              name: 'two_sum.py',
              language: 'python',
              text: 'for i in nums: pass\n',
              codeVersionId: VERSION_ID,
              version: 1,
            },
          ],
        },
      ],
      versions: {
        [VERSION_ID]: {
          id: VERSION_ID,
          chatId: CHAT_ID,
          version: 1,
          name: 'two_sum.py',
          language: 'python',
          text: 'for i in nums: pass\n',
          createdAt: CREATED_AT,
          notes: [],
        },
      },
    })
    await openChat()

    fireEvent.click(screen.getByRole('button', { name: /two_sum\.py\s*· v1/u }))
    const panel = await screen.findByRole('complementary', { name: 'Code editor' })
    await within(panel).findByText('v1 · Read-only')
    const sent = codeBox(panel)
    expect(sent.textContent).toContain('for i in nums: pass')
    expect(sent.getAttribute('contenteditable')).toBe('false')
    expect(within(panel).queryByRole('button', { name: 'Send to chat' })).toBeNull()

    fireEvent.click(within(panel).getByRole('button', { name: 'Edit a copy' }))
    await within(panel).findByRole('button', { name: 'Send to chat' })
    const copy = codeBox(panel)
    expect(copy.getAttribute('contenteditable')).toBe('true')
    expect(copy.textContent).toContain('for i in nums: pass')
    expect(JSON.parse(localStorage.getItem(DRAFT_KEY) ?? '{}')).toMatchObject({
      text: 'for i in nums: pass\n',
    })
  })
})
