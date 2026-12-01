import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { ChatSidebar } from '../src/components/chat-sidebar'
import { ProjectSources } from '../src/components/project-sources'
import type { Project } from '../src/lib/chat'

/**
 * Project Sources (ticket #94): stub `fetch` for list/add/open/rename/replace/
 * remove, selected-file path on the GUI control, and Sources menu reachability.
 */

const PROJECT_ID = '660e8400-e29b-41d4-a716-446655440010'
const SOURCE_A = '770e8400-e29b-41d4-a716-446655440020'
const SOURCE_B = '770e8400-e29b-41d4-a716-446655440021'
const CREATED_AT = 1_700_000_000_000

const PROJECT: Project = {
  id: PROJECT_ID,
  title: 'Graph theory',
  goal: 'Learn graphs',
  path: ['Trees'],
  nextStep: 'DFS',
  createdAt: CREATED_AT,
  goalHistory: [{ goal: 'Learn graphs', changedAt: CREATED_AT }],
}

interface SourceRow {
  id: string
  name: string
  kind: 'text' | 'file'
  passages: Array<{ text: string }>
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

function installSourcesFetch(initial: SourceRow[] = []) {
  const store = new Map<string, SourceRow>(initial.map((row) => [row.id, structuredClone(row)]))
  const calls: Array<{ method: string; path: string; body: unknown }> = []

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = pathOf(input)
    const method = methodOf(input, init)
    const parsed = bodyOf(input, init)
    calls.push({ method, path, body: parsed })

    const listPath = `/projects/${PROJECT_ID}/sources`
    if (path === listPath && method === 'GET') {
      return jsonResponse({
        sources: [...store.values()].map(({ id, name, kind }) => ({ id, name, kind })),
      })
    }
    if (path === listPath && method === 'POST') {
      const body = parsed as { kind: 'text' | 'file'; name: string; text: string }
      const id = [...store.keys()].includes(SOURCE_A) ? SOURCE_B : SOURCE_A
      const row: SourceRow = {
        id,
        name: body.name,
        kind: body.kind,
        passages: [{ text: body.text }],
      }
      store.set(id, row)
      return jsonResponse({ source: row }, 201)
    }

    const detailMatch = /^\/projects\/([^/]+)\/sources\/([^/]+)$/.exec(path)
    if (detailMatch) {
      const sourceId = detailMatch[2]!
      const existing = store.get(sourceId)
      if (!existing) {
        return jsonResponse({ error: 'not found' }, 404)
      }
      if (method === 'GET') {
        return jsonResponse({ source: existing })
      }
      if (method === 'PATCH') {
        const body = parsed as
          | { name: string }
          | { kind: 'text' | 'file'; name: string; text: string }
        if ('text' in body) {
          existing.kind = body.kind
          existing.name = body.name
          existing.passages = [{ text: body.text }]
        } else {
          existing.name = body.name
        }
        store.set(sourceId, existing)
        return jsonResponse({ source: existing })
      }
      if (method === 'DELETE') {
        store.delete(sourceId)
        return emptyResponse(204)
      }
    }

    return jsonResponse({ error: `unhandled ${method} ${path}` }, 500)
  })

  vi.stubGlobal('fetch', fetchMock)
  return { calls }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('ProjectSources HTTP seams', () => {
  it('lists, adds pasted text, opens, renames, replaces, and removes', async () => {
    const { calls } = installSourcesFetch([
      {
        id: SOURCE_A,
        name: 'intro.txt',
        kind: 'text',
        passages: [{ text: 'first' }, { text: '\n\n' }, { text: 'draft' }],
      },
    ])
    const onBack = vi.fn()

    render(<ProjectSources project={PROJECT} onBack={onBack} />)

    const root = await screen.findByTestId('project-sources')
    await waitFor(() => {
      expect(within(root).getByRole('list', { name: 'Source list' })).toBeTruthy()
    })
    const list = within(root).getByRole('list', { name: 'Source list' })
    // Open control is "name (kind)"; Remove is "Remove name" — keep names distinct.
    expect(within(list).getByRole('button', { name: 'intro.txt (text)' })).toBeTruthy()

    fireEvent.click(within(root).getByRole('button', { name: 'Add source' }))
    fireEvent.change(within(root).getByLabelText('Name'), { target: { value: 'second notes' } })
    fireEvent.change(within(root).getByLabelText('Pasted text'), {
      target: { value: 'more content' },
    })
    fireEvent.click(within(root).getByRole('button', { name: 'Save pasted text' }))

    await waitFor(() => {
      expect(
        calls.find((c) => c.method === 'POST' && c.path === `/projects/${PROJECT_ID}/sources`)
          ?.body,
      ).toEqual({ kind: 'text', name: 'second notes', text: 'more content' })
    })
    await waitFor(() => {
      expect(within(root).getByRole('heading', { level: 3, name: /second notes/ })).toBeTruthy()
    })

    fireEvent.click(within(root).getByRole('button', { name: 'Close' }))
    await waitFor(() => {
      expect(
        within(within(root).getByRole('list', { name: 'Source list' })).getByRole('button', {
          name: 'intro.txt (text)',
        }),
      ).toBeTruthy()
    })
    fireEvent.click(
      within(within(root).getByRole('list', { name: 'Source list' })).getByRole('button', {
        name: 'intro.txt (text)',
      }),
    )
    await waitFor(() => {
      expect(within(root).getByLabelText('Passages').textContent).toBe('first\n\ndraft')
    })

    fireEvent.click(within(root).getByRole('button', { name: 'Rename' }))
    fireEvent.change(within(root).getByLabelText('Name'), { target: { value: 'intro-renamed' } })
    fireEvent.click(within(root).getByRole('button', { name: 'Save name' }))
    await waitFor(() => {
      expect(within(root).getByRole('heading', { level: 3, name: /intro-renamed/ })).toBeTruthy()
    })
    expect(
      calls.some(
        (c) =>
          c.method === 'PATCH' &&
          c.path === `/projects/${PROJECT_ID}/sources/${SOURCE_A}` &&
          c.body &&
          typeof c.body === 'object' &&
          'name' in c.body &&
          !('text' in c.body) &&
          (c.body as { name: string }).name === 'intro-renamed',
      ),
    ).toBe(true)

    fireEvent.click(within(root).getByRole('button', { name: 'Replace' }))
    fireEvent.change(within(root).getByLabelText('Name'), { target: { value: 'intro-renamed' } })
    fireEvent.change(within(root).getByLabelText('Replacement text'), {
      target: { value: 'replaced body' },
    })
    fireEvent.click(within(root).getByRole('button', { name: 'Save replacement' }))
    await waitFor(() => {
      expect(within(root).getByLabelText('Passages').textContent).toBe('replaced body')
    })
    expect(
      calls.find(
        (c) =>
          c.method === 'PATCH' &&
          c.path === `/projects/${PROJECT_ID}/sources/${SOURCE_A}` &&
          c.body &&
          typeof c.body === 'object' &&
          'text' in c.body,
      )?.body,
    ).toEqual({ kind: 'text', name: 'intro-renamed', text: 'replaced body' })

    fireEvent.click(within(root).getByRole('button', { name: 'Remove' }))
    const dialog = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }))
    await waitFor(() => {
      expect(
        calls.some(
          (c) => c.method === 'DELETE' && c.path === `/projects/${PROJECT_ID}/sources/${SOURCE_A}`,
        ),
      ).toBe(true)
    })
    await waitFor(() => {
      expect(within(root).queryByRole('button', { name: 'intro-renamed (text)' })).toBeNull()
    })

    fireEvent.click(within(root).getByRole('button', { name: 'Back' }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('posts selected file basename and text as kind file from the picker', async () => {
    const { calls } = installSourcesFetch()
    render(<ProjectSources project={PROJECT} onBack={() => {}} />)

    const root = await screen.findByTestId('project-sources')
    await waitFor(() => {
      expect(within(root).getByRole('button', { name: 'Add source' })).toBeTruthy()
    })
    fireEvent.click(within(root).getByRole('button', { name: 'Add source' }))

    const fileInput = within(root).getByLabelText('Or choose a file') as HTMLInputElement
    expect(fileInput.accept).toContain('.md')
    const file = new File(['file body'], 'chapter.md', { type: 'text/markdown' })
    fireEvent.change(fileInput, { target: { files: [file] } })

    await waitFor(() => {
      expect(
        calls.find((c) => c.method === 'POST' && c.path === `/projects/${PROJECT_ID}/sources`)
          ?.body,
      ).toEqual({ kind: 'file', name: 'chapter.md', text: 'file body' })
    })
    await waitFor(() => {
      expect(within(root).getByRole('heading', { level: 3, name: /chapter\.md/ })).toBeTruthy()
    })
  })
})

describe('ChatSidebar Sources menu', () => {
  it('exposes Sources and calls onOpenSources with the project', async () => {
    const onOpenSources = vi.fn()
    render(
      <ChatSidebar
        chats={[]}
        projects={[PROJECT]}
        selectedId={undefined}
        onNewChat={() => {}}
        onOpenChat={() => {}}
        onDeleteChat={() => {}}
        onNewProject={() => {}}
        onEditProject={() => {}}
        onDeleteProject={() => {}}
        onOpenSources={onOpenSources}
      />,
    )

    const sidebar = screen.getByRole('complementary', { name: 'Chats' })
    fireEvent.click(within(sidebar).getByRole('button', { name: `Actions for ${PROJECT.title}` }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Sources' }))
    expect(onOpenSources).toHaveBeenCalledWith(PROJECT)
  })
})
