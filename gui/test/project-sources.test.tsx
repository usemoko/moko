import { SidebarProvider } from '@moko/ui/components/sidebar'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { ProjectSources } from '../src/components/project-sources'
import { ShellSlotsProvider, useShellSlotTargets } from '../src/components/shell-slots'
import { setAgentAuthState } from '../src/lib/agent-auth/state'
import type { Project } from '../src/lib/chat'

const PROJECT_ID = '660e8400-e29b-41d4-a716-446655440010'
const SOURCE_A = '770e8400-e29b-41d4-a716-446655440020'
const SOURCE_B = '770e8400-e29b-41d4-a716-446655440021'
const PREVIEW_ID = '880e8400-e29b-41d4-a716-446655440030'
const CREATED_AT = 1_700_000_000_000

const PROJECT: Project = {
  id: PROJECT_ID,
  title: 'Quorum lab',
  goal: 'Diagnose stale reads',
  path: ['Read notes'],
  nextStep: 'Add a source',
  createdAt: CREATED_AT,
  goalHistory: [{ goal: 'Diagnose stale reads', changedAt: CREATED_AT }],
}

interface SourceRow {
  id: string
  name: string
  kind: string
  passages: { text: string; page?: number }[]
  originUrl?: string
  fetchedAt?: number
  unreadablePages?: number[]
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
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

function installSourcesFetch(
  initial: SourceRow[] = [],
  options?: { failUrl?: string; failPreviewDelete?: boolean },
) {
  const store = new Map<string, SourceRow>(initial.map((row) => [row.id, structuredClone(row)]))
  const previews = new Map<
    string,
    {
      name: string
      passages: SourceRow['passages']
      unreadablePages: number[]
      replaceSourceId?: string
    }
  >()
  let previewDeleteFailures = options?.failPreviewDelete === true ? 1 : 0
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
      const body = parsed as Record<string, unknown>
      if (body.kind === 'url') {
        const url = String(body.url ?? '')
        if (options?.failUrl && url === options.failUrl) {
          return jsonResponse({ error: 'That web page needs a sign-in' }, 422)
        }
        const id = [...store.keys()].includes(SOURCE_A) ? SOURCE_B : SOURCE_A
        const row: SourceRow = {
          id,
          name: 'Fetched page',
          kind: 'url',
          originUrl: url,
          fetchedAt: CREATED_AT,
          passages: [{ text: 'fetched body' }],
        }
        store.set(id, row)
        return jsonResponse({ source: row }, 201)
      }
      if (body.kind === 'pdf') {
        const replaceSourceId =
          typeof body.replaceSourceId === 'string' ? body.replaceSourceId : undefined
        const name = String(body.name ?? 'doc.pdf')
        if (replaceSourceId !== undefined && store.has(replaceSourceId) && name === 'full.pdf') {
          const row: SourceRow = {
            id: replaceSourceId,
            name,
            kind: 'pdf',
            passages: [{ text: 'full replace body', page: 1 }],
          }
          store.set(replaceSourceId, row)
          return jsonResponse({ source: row }, 201)
        }
        previews.set(PREVIEW_ID, {
          name,
          passages: [{ text: 'Recovered page one', page: 1 }],
          unreadablePages: [2, 3],
          ...(replaceSourceId === undefined ? {} : { replaceSourceId }),
        })
        return jsonResponse({
          previewId: PREVIEW_ID,
          name,
          passages: [{ text: 'Recovered page one', page: 1 }],
          unreadablePages: [2, 3],
        })
      }
      const id = [...store.keys()].includes(SOURCE_A) ? SOURCE_B : SOURCE_A
      const row: SourceRow = {
        id,
        name: String(body.name),
        kind: String(body.kind),
        passages: [{ text: String(body.text ?? '') }],
      }
      store.set(id, row)
      return jsonResponse({ source: row }, 201)
    }

    if (path === `${listPath}/preview` && method === 'POST') {
      const body = parsed as { previewId?: string; replaceSourceId?: string }
      const pending = body.previewId ? previews.get(body.previewId) : undefined
      if (!pending) {
        return jsonResponse({ error: 'unknown preview' }, 404)
      }
      previews.delete(body.previewId!)
      const replaceSourceId = body.replaceSourceId ?? pending.replaceSourceId
      if (replaceSourceId !== undefined) {
        if (!store.has(replaceSourceId)) {
          return jsonResponse({ error: `unknown source: ${replaceSourceId}` }, 404)
        }
        const row: SourceRow = {
          id: replaceSourceId,
          name: pending.name,
          kind: 'pdf',
          passages: pending.passages,
          unreadablePages: pending.unreadablePages,
        }
        store.set(replaceSourceId, row)
        return jsonResponse({ source: row }, 200)
      }
      const id = [...store.keys()].includes(SOURCE_A) ? SOURCE_B : SOURCE_A
      const row: SourceRow = {
        id,
        name: pending.name,
        kind: 'pdf',
        passages: pending.passages,
        unreadablePages: pending.unreadablePages,
      }
      store.set(id, row)
      return jsonResponse({ source: row }, 201)
    }
    const previewDeleteMatch = /^\/projects\/([^/]+)\/sources\/preview\/([^/]+)$/.exec(path)
    if (previewDeleteMatch && method === 'DELETE') {
      const previewId = previewDeleteMatch[2]!
      if (previewDeleteFailures > 0) {
        previewDeleteFailures -= 1
        return jsonResponse({ error: 'preview release failed' }, 500)
      }
      if (!previews.delete(previewId)) {
        return jsonResponse({ error: `unknown preview: ${previewId}` }, 404)
      }
      return emptyResponse(204)
    }
    const refreshMatch = /^\/projects\/([^/]+)\/sources\/([^/]+)\/refresh$/.exec(path)
    if (refreshMatch && method === 'POST') {
      const sourceId = refreshMatch[2]!
      const existing = store.get(sourceId)
      if (!existing) {
        return jsonResponse({ error: 'not found' }, 404)
      }
      existing.passages = [{ text: 'refreshed body' }]
      existing.fetchedAt = CREATED_AT + 1_000
      store.set(sourceId, existing)
      return jsonResponse({ source: existing })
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
        const body = parsed as Record<string, unknown>
        if ('text' in body) {
          existing.kind = String(body.kind)
          existing.name = String(body.name)
          existing.passages = [{ text: String(body.text) }]
        } else {
          existing.name = String(body.name)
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
  return { calls, store, previews }
}

function Harness() {
  const { elements, refs } = useShellSlotTargets()
  return (
    <SidebarProvider>
      <div ref={refs.header} />
      <ShellSlotsProvider elements={elements}>
        <ProjectSources project={PROJECT} onProject={() => {}} onSwitchAccount={() => {}} />
      </ShellSlotsProvider>
      <div ref={refs.panel} />
    </SidebarProvider>
  )
}

function renderSources() {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  })
  return render(<Harness />)
}

async function openAddDialog(tab?: string): Promise<HTMLElement> {
  fireEvent.click(
    (await screen.findAllByRole('button', { name: /^(Add source|Add a link or notes)$/u }))[0]!,
  )
  const dialog = await screen.findByRole('dialog')
  if (tab) fireEvent.click(within(dialog).getByRole('tab', { name: tab }))
  return dialog
}

async function openRowMenu(name: string, item: string): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: `Actions for ${name}` }))
  fireEvent.click(await screen.findByRole('menuitem', { name: item }))
}

const PDF = () =>
  new File([new Uint8Array([37, 80, 68, 70])], 'scan.pdf', { type: 'application/pdf' })

function pickFile(dialog: HTMLElement, file: File): void {
  fireEvent.change(within(dialog).getByLabelText('Choose a file'), { target: { files: [file] } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add file' }))
}

type Calls = Array<{ method: string; path: string; body: unknown }>

const posts = (calls: Calls) =>
  calls.filter((c) => c.method === 'POST' && c.path === `/projects/${PROJECT_ID}/sources`)

const previewDeletes = (calls: Calls) =>
  calls.filter(
    (c) =>
      c.method === 'DELETE' && c.path === `/projects/${PROJECT_ID}/sources/preview/${PREVIEW_ID}`,
  )

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
})

describe('ProjectSources HTTP seams', () => {
  it('lists, adds pasted text, opens, renames, replaces, and deletes', async () => {
    const { calls } = installSourcesFetch([
      {
        id: SOURCE_A,
        name: 'intro.txt',
        kind: 'text',
        passages: [{ text: 'first' }, { text: '\n\n' }, { text: 'draft' }],
      },
    ])
    renderSources()
    await screen.findByRole('list', { name: 'Source list' })

    const dialog = await openAddDialog('Paste')
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'second notes' } })
    fireEvent.change(within(dialog).getByLabelText('Pasted text'), {
      target: { value: 'more content' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save pasted text' }))
    await waitFor(() => {
      expect(posts(calls)[0]?.body).toEqual({
        kind: 'text',
        name: 'second notes',
        text: 'more content',
      })
    })
    await screen.findByRole('complementary', { name: 'second notes' })

    fireEvent.click(await screen.findByRole('button', { name: /^intro\.txt/ }))
    const panel = await screen.findByRole('complementary', { name: 'intro.txt' })
    await waitFor(() => {
      expect(within(panel).getByLabelText('Passages').textContent).toBe('first\n\ndraft')
    })

    await openRowMenu('intro.txt', 'Rename')
    const input = screen.getByLabelText('Rename intro.txt')
    fireEvent.change(input, { target: { value: 'intro-renamed' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^intro-renamed/ })).toBeTruthy()
    })
    expect(
      calls.some(
        (c) =>
          c.method === 'PATCH' &&
          c.path === `/projects/${PROJECT_ID}/sources/${SOURCE_A}` &&
          JSON.stringify(c.body) === JSON.stringify({ name: 'intro-renamed' }),
      ),
    ).toBe(true)

    await openRowMenu('intro-renamed', 'Replace')
    const replace = await screen.findByRole('dialog')
    fireEvent.change(await within(replace).findByLabelText('Replacement text'), {
      target: { value: 'replaced body' },
    })
    fireEvent.click(within(replace).getByRole('button', { name: 'Save replacement' }))
    await waitFor(() => {
      expect(
        calls.find((c) => c.method === 'PATCH' && c.body && 'text' in (c.body as object))?.body,
      ).toEqual({ kind: 'text', name: 'intro-renamed', text: 'replaced body' })
    })

    await openRowMenu('intro-renamed', 'Delete')
    const confirm = await screen.findByRole('alertdialog')
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }))
    await waitFor(() => {
      expect(
        calls.some(
          (c) => c.method === 'DELETE' && c.path === `/projects/${PROJECT_ID}/sources/${SOURCE_A}`,
        ),
      ).toBe(true)
    })
  })

  it('cancels inline rename with Escape', async () => {
    const { calls } = installSourcesFetch([
      { id: SOURCE_A, name: 'a.txt', kind: 'text', passages: [] },
    ])
    renderSources()
    await openRowMenu('a.txt', 'Rename')
    fireEvent.keyDown(screen.getByLabelText('Rename a.txt'), { key: 'Escape' })
    expect(screen.queryByLabelText('Rename a.txt')).toBeNull()
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false)
  })

  it('posts selected file basename and text as kind file from the picker', async () => {
    const { calls } = installSourcesFetch()
    renderSources()
    const dialog = await openAddDialog()
    const input = within(dialog).getByLabelText('Choose a file') as HTMLInputElement
    expect(input.accept).toContain('.md')
    expect(input.accept).toContain('.pdf')
    pickFile(dialog, new File(['file body'], 'chapter.md', { type: 'text/markdown' }))
    await waitFor(() => {
      expect(posts(calls)[0]?.body).toEqual({ kind: 'file', name: 'chapter.md', text: 'file body' })
    })
    await screen.findByRole('complementary', { name: 'chapter.md' })
  })

  it('adds a URL source and refreshes only on demand', async () => {
    const { calls } = installSourcesFetch()
    renderSources()
    const dialog = await openAddDialog('Link')
    fireEvent.change(within(dialog).getByLabelText('Web page URL'), {
      target: { value: 'https://example.com/notes' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add from URL' }))
    await waitFor(() => {
      expect(posts(calls)[0]?.body).toEqual({ kind: 'url', url: 'https://example.com/notes' })
    })
    const panel = await screen.findByRole('complementary', { name: 'Fetched page' })
    expect(within(panel).getByText('https://example.com/notes')).toBeTruthy()

    fireEvent.click(within(panel).getByRole('button', { name: 'Refresh from URL' }))
    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.method === 'POST' && c.path === `/projects/${PROJECT_ID}/sources/${SOURCE_A}/refresh`,
        ),
      ).toBe(true)
    })
    await waitFor(() => {
      expect(within(panel).getByLabelText('Passages').textContent).toBe('refreshed body')
    })
  })

  it('falls back to the Paste tab when a URL is rejected', async () => {
    const failUrl = 'https://example.com/login-wall'
    const { calls } = installSourcesFetch([], { failUrl })
    renderSources()
    const dialog = await openAddDialog('Link')
    fireEvent.change(within(dialog).getByLabelText('Web page URL'), { target: { value: failUrl } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add from URL' }))

    await waitFor(() => {
      expect(within(dialog).getByTestId('url-fallback-notice').textContent).toMatch(
        /paste the text/i,
      )
    })
    expect(within(dialog).getByRole('alert').textContent).toMatch(/sign-in/i)
    expect((within(dialog).getByLabelText('Name') as HTMLInputElement).value).toBe(failUrl)

    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'manual notes' } })
    fireEvent.change(within(dialog).getByLabelText('Paste the page text'), {
      target: { value: 'pasted after rejection' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save pasted text' }))
    await waitFor(() => {
      expect(posts(calls).at(-1)?.body).toEqual({
        kind: 'text',
        name: 'manual notes',
        text: 'pasted after rejection',
      })
    })
  })

  it('reviews a partial PDF then cancels or keeps it', async () => {
    const { calls, previews } = installSourcesFetch()
    renderSources()
    let dialog = await openAddDialog()
    pickFile(dialog, PDF())
    const review = await screen.findByTestId('pdf-partial-preview')
    expect(posts(calls)[0]?.body).toEqual(
      expect.objectContaining({ kind: 'pdf', name: 'scan.pdf', dataBase64: expect.any(String) }),
    )
    expect('replaceSourceId' in (posts(calls)[0]!.body as object)).toBe(false)
    expect(within(review).getByText(/2, 3/)).toBeTruthy()
    expect(within(review).getByLabelText('Preview passages').textContent).toMatch(
      /Recovered page one/,
    )

    fireEvent.click(within(review).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(previewDeletes(calls)).toHaveLength(1))
    await waitFor(() => expect(screen.queryByTestId('pdf-partial-preview')).toBeNull())
    expect(previews.has(PREVIEW_ID)).toBe(false)

    dialog = await openAddDialog()
    pickFile(dialog, PDF())
    fireEvent.click(
      within(await screen.findByTestId('pdf-partial-preview')).getByRole('button', {
        name: 'Keep what we read',
      }),
    )
    await waitFor(() => {
      expect(
        calls.find(
          (c) => c.method === 'POST' && c.path === `/projects/${PROJECT_ID}/sources/preview`,
        )?.body,
      ).toEqual({ previewId: PREVIEW_ID })
    })
    await screen.findByRole('complementary', { name: 'scan.pdf' })
  })

  it('keeps the preview retryable when cancel fails to release it', async () => {
    const { calls, previews } = installSourcesFetch([], { failPreviewDelete: true })
    renderSources()
    const dialog = await openAddDialog()
    pickFile(dialog, PDF())
    const review = await screen.findByTestId('pdf-partial-preview')

    fireEvent.click(within(review).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => {
      expect(within(review).getByRole('alert').textContent).toMatch(/preview release failed/)
    })
    expect(previews.has(PREVIEW_ID)).toBe(true)

    fireEvent.click(within(review).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByTestId('pdf-partial-preview')).toBeNull())
    expect(previewDeletes(calls)).toHaveLength(2)
    expect(previews.has(PREVIEW_ID)).toBe(false)
  })

  it('releases an open preview when the panel unmounts', async () => {
    const { calls, previews } = installSourcesFetch()
    const view = renderSources()
    const dialog = await openAddDialog()
    pickFile(dialog, PDF())
    await screen.findByTestId('pdf-partial-preview')

    view.unmount()
    await waitFor(() => expect(previewDeletes(calls)).toHaveLength(1))
    expect(previews.has(PREVIEW_ID)).toBe(false)
  })

  it('replaces a PDF via POST create replaceSourceId (full and partial confirm)', async () => {
    const { calls } = installSourcesFetch([
      { id: SOURCE_A, name: 'old.pdf', kind: 'pdf', passages: [{ text: 'old page', page: 1 }] },
    ])
    renderSources()
    await openRowMenu('old.pdf', 'Replace')
    let dialog = await screen.findByRole('dialog')
    const full = new File([new Uint8Array([37, 80, 68, 70, 1])], 'full.pdf', {
      type: 'application/pdf',
    })
    fireEvent.change(await within(dialog).findByLabelText('Or replace from file'), {
      target: { files: [full] },
    })
    await waitFor(() => {
      expect(
        calls.find((c) => c.method === 'POST' && (c.body as { name?: string })?.name === 'full.pdf')
          ?.body,
      ).toEqual(
        expect.objectContaining({ kind: 'pdf', name: 'full.pdf', replaceSourceId: SOURCE_A }),
      )
    })
    const panel = await screen.findByRole('complementary', { name: 'full.pdf' })
    expect(within(panel).getByLabelText('Passages').textContent).toMatch(/full replace body/)
    expect(
      calls.some((c) => c.method === 'PATCH' && (c.body as { kind?: string })?.kind === 'pdf'),
    ).toBe(false)

    await openRowMenu('full.pdf', 'Replace')
    dialog = await screen.findByRole('dialog')
    const partial = new File([new Uint8Array([37, 80, 68, 70, 2])], 'scan-replace.pdf', {
      type: 'application/pdf',
    })
    fireEvent.change(await within(dialog).findByLabelText('Or replace from file'), {
      target: { files: [partial] },
    })
    const review = await screen.findByTestId('pdf-partial-preview')
    expect(posts(calls).at(-1)?.body).toEqual(
      expect.objectContaining({ kind: 'pdf', name: 'scan-replace.pdf', replaceSourceId: SOURCE_A }),
    )
    fireEvent.click(within(review).getByRole('button', { name: 'Keep what we read' }))
    await waitFor(() => {
      expect(
        calls.find(
          (c) =>
            c.method === 'POST' &&
            c.path === `/projects/${PROJECT_ID}/sources/preview` &&
            (c.body as { replaceSourceId?: string })?.replaceSourceId === SOURCE_A,
        )?.body,
      ).toEqual({ previewId: PREVIEW_ID, replaceSourceId: SOURCE_A })
    })
    await screen.findByRole('complementary', { name: 'scan-replace.pdf' })
  })

  it('shows eligible-account notice when the selection cannot receive excerpts', async () => {
    setAgentAuthState({
      status: 'logged-in',
      accounts: [
        {
          provider: 'anthropic',
          type: 'oauth',
          key: 'claude-1',
          email: 'learner@example.com',
          groundingEligible: false,
        } as never,
        {
          provider: 'openai',
          type: 'oauth',
          key: 'chatgpt-1',
          email: 'gpt@example.com',
          groundingEligible: true,
        } as never,
      ],
      reLogin: [],
      selection: { provider: 'anthropic', account: 'claude-1', model: 'claude-sonnet-4-5' },
    })
    installSourcesFetch()
    renderSources()
    const notice = await screen.findByTestId('sources-eligibility-notice')
    expect(notice.textContent).toMatch(/can’t read Project sources/i)
    expect(notice.textContent).toMatch(/gpt@example.com/)
    expect(notice.textContent).toMatch(/OpenAI/)
  })
})
