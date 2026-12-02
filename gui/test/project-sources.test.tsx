import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { ChatSidebar } from '../src/components/chat-sidebar'
import { ProjectSources } from '../src/components/project-sources'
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

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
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
    expect(fileInput.accept).toContain('.pdf')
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

  it('adds a URL source and refreshes only on demand', async () => {
    const { calls } = installSourcesFetch()
    render(<ProjectSources project={PROJECT} onBack={() => {}} />)
    const root = await screen.findByTestId('project-sources')
    await waitFor(() => {
      expect(within(root).getByRole('button', { name: 'Add source' })).toBeTruthy()
    })

    fireEvent.click(within(root).getByRole('button', { name: 'Add source' }))
    fireEvent.change(within(root).getByLabelText('Web page URL'), {
      target: { value: 'https://example.com/notes' },
    })
    fireEvent.click(within(root).getByRole('button', { name: 'Add from URL' }))

    await waitFor(() => {
      expect(
        calls.find((c) => c.method === 'POST' && c.path === `/projects/${PROJECT_ID}/sources`)
          ?.body,
      ).toEqual({ kind: 'url', url: 'https://example.com/notes' })
    })
    await waitFor(() => {
      expect(within(root).getByRole('heading', { level: 3, name: /Fetched page/ })).toBeTruthy()
    })
    expect(within(root).getByText(/https:\/\/example.com\/notes/)).toBeTruthy()

    fireEvent.click(within(root).getByRole('button', { name: 'Refresh' }))
    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.method === 'POST' && c.path === `/projects/${PROJECT_ID}/sources/${SOURCE_A}/refresh`,
        ),
      ).toBe(true)
    })
    await waitFor(() => {
      expect(within(root).getByLabelText('Passages').textContent).toBe('refreshed body')
    })
  })

  it('keeps paste and upload fallback when a URL is rejected', async () => {
    const failUrl = 'https://example.com/login-wall'
    const { calls } = installSourcesFetch([], { failUrl })
    render(<ProjectSources project={PROJECT} onBack={() => {}} />)
    const root = await screen.findByTestId('project-sources')
    fireEvent.click(await within(root).findByRole('button', { name: 'Add source' }))

    fireEvent.change(within(root).getByLabelText('Web page URL'), {
      target: { value: failUrl },
    })
    fireEvent.click(within(root).getByRole('button', { name: 'Add from URL' }))

    await waitFor(() => {
      expect(within(root).getByTestId('url-fallback-notice').textContent).toMatch(/paste the text/i)
    })
    expect(within(root).getByRole('alert').textContent).toMatch(/sign-in/i)
    expect(within(root).getByLabelText('Paste the page text')).toBeTruthy()
    expect(within(root).getByLabelText('Or upload a copy')).toBeTruthy()

    fireEvent.change(within(root).getByLabelText('Web page URL'), { target: { value: '' } })
    fireEvent.change(within(root).getByLabelText('Name'), { target: { value: 'manual notes' } })
    fireEvent.change(within(root).getByLabelText('Paste the page text'), {
      target: { value: 'pasted after rejection' },
    })
    fireEvent.click(within(root).getByRole('button', { name: 'Save pasted text' }))

    await waitFor(() => {
      expect(
        calls
          .filter((c) => c.method === 'POST' && c.path === `/projects/${PROJECT_ID}/sources`)
          .at(-1)?.body,
      ).toEqual({ kind: 'text', name: 'manual notes', text: 'pasted after rejection' })
    })
  })

  it('reviews a partial PDF then confirms or cancels', async () => {
    const { calls, previews } = installSourcesFetch()
    render(<ProjectSources project={PROJECT} onBack={() => {}} />)
    const root = await screen.findByTestId('project-sources')
    fireEvent.click(await within(root).findByRole('button', { name: 'Add source' }))

    const fileInput = within(root).getByLabelText('Or choose a file') as HTMLInputElement
    const pdf = new File([new Uint8Array([37, 80, 68, 70])], 'scan.pdf', {
      type: 'application/pdf',
    })
    fireEvent.change(fileInput, { target: { files: [pdf] } })

    await waitFor(() => {
      expect(within(root).getByTestId('pdf-partial-preview')).toBeTruthy()
    })
    const createCall = calls.find(
      (c) => c.method === 'POST' && c.path === `/projects/${PROJECT_ID}/sources`,
    )
    expect(createCall?.body).toEqual(
      expect.objectContaining({ kind: 'pdf', name: 'scan.pdf', dataBase64: expect.any(String) }),
    )
    expect(
      createCall?.body &&
        typeof createCall.body === 'object' &&
        !('replaceSourceId' in (createCall.body as object)),
    ).toBe(true)
    expect(within(root).getByText(/2, 3/)).toBeTruthy()
    expect(within(root).getByLabelText('Preview passages').textContent).toMatch(
      /Recovered page one/,
    )

    fireEvent.click(within(root).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.method === 'DELETE' &&
            c.path === `/projects/${PROJECT_ID}/sources/preview/${PREVIEW_ID}`,
        ),
      ).toBe(true)
    })
    await waitFor(() => {
      expect(within(root).queryByTestId('pdf-partial-preview')).toBeNull()
    })
    expect(previews.has(PREVIEW_ID)).toBe(false)
    expect(
      calls.some(
        (c) => c.method === 'POST' && c.path === `/projects/${PROJECT_ID}/sources/preview`,
      ),
    ).toBe(false)

    fireEvent.click(within(root).getByRole('button', { name: 'Add source' }))
    fireEvent.change(within(root).getByLabelText('Or choose a file'), {
      target: { files: [pdf] },
    })
    await waitFor(() => {
      expect(within(root).getByTestId('pdf-partial-preview')).toBeTruthy()
    })
    fireEvent.click(within(root).getByRole('button', { name: 'Confirm partial source' }))
    await waitFor(() => {
      const confirm = calls.find(
        (c) => c.method === 'POST' && c.path === `/projects/${PROJECT_ID}/sources/preview`,
      )
      expect(confirm?.body).toEqual({ previewId: PREVIEW_ID })
    })
    await waitFor(() => {
      expect(within(root).getByRole('heading', { level: 3, name: /scan\.pdf/ })).toBeTruthy()
    })
  })

  it('keeps the preview retryable when cancel fails to release it', async () => {
    const { calls, previews } = installSourcesFetch([], { failPreviewDelete: true })
    render(<ProjectSources project={PROJECT} onBack={() => {}} />)
    const root = await screen.findByTestId('project-sources')
    fireEvent.click(await within(root).findByRole('button', { name: 'Add source' }))

    const fileInput = within(root).getByLabelText('Or choose a file') as HTMLInputElement
    const pdf = new File([new Uint8Array([37, 80, 68, 70])], 'scan.pdf', {
      type: 'application/pdf',
    })
    fireEvent.change(fileInput, { target: { files: [pdf] } })
    await waitFor(() => {
      expect(within(root).getByTestId('pdf-partial-preview')).toBeTruthy()
    })

    fireEvent.click(within(root).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => {
      expect(within(root).getByRole('alert').textContent).toMatch(/preview release failed/)
    })
    expect(within(root).getByTestId('pdf-partial-preview')).toBeTruthy()
    expect(previews.has(PREVIEW_ID)).toBe(true)

    fireEvent.click(within(root).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => {
      expect(within(root).queryByTestId('pdf-partial-preview')).toBeNull()
    })
    expect(
      calls.filter(
        (c) =>
          c.method === 'DELETE' &&
          c.path === `/projects/${PROJECT_ID}/sources/preview/${PREVIEW_ID}`,
      ),
    ).toHaveLength(2)
    expect(previews.has(PREVIEW_ID)).toBe(false)
  })

  it('releases an open preview when the panel unmounts', async () => {
    const { calls, previews } = installSourcesFetch()
    const view = render(<ProjectSources project={PROJECT} onBack={() => {}} />)
    const root = await screen.findByTestId('project-sources')
    fireEvent.click(await within(root).findByRole('button', { name: 'Add source' }))

    const fileInput = within(root).getByLabelText('Or choose a file') as HTMLInputElement
    const pdf = new File([new Uint8Array([37, 80, 68, 70])], 'scan.pdf', {
      type: 'application/pdf',
    })
    fireEvent.change(fileInput, { target: { files: [pdf] } })
    await waitFor(() => {
      expect(within(root).getByTestId('pdf-partial-preview')).toBeTruthy()
    })

    view.unmount()
    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.method === 'DELETE' &&
            c.path === `/projects/${PROJECT_ID}/sources/preview/${PREVIEW_ID}`,
        ),
      ).toBe(true)
    })
    expect(previews.has(PREVIEW_ID)).toBe(false)
  })

  it('replaces a PDF via POST create replaceSourceId (full and partial confirm)', async () => {
    const { calls } = installSourcesFetch([
      {
        id: SOURCE_A,
        name: 'old.pdf',
        kind: 'pdf',
        passages: [{ text: 'old page', page: 1 }],
      },
    ])
    render(<ProjectSources project={PROJECT} onBack={() => {}} />)
    const root = await screen.findByTestId('project-sources')
    await waitFor(() => {
      expect(
        within(within(root).getByRole('list', { name: 'Source list' })).getByRole('button', {
          name: 'old.pdf (pdf)',
        }),
      ).toBeTruthy()
    })

    fireEvent.click(
      within(within(root).getByRole('list', { name: 'Source list' })).getByRole('button', {
        name: 'old.pdf (pdf)',
      }),
    )
    await waitFor(() => {
      expect(within(root).getByRole('heading', { level: 3, name: /old\.pdf/ })).toBeTruthy()
    })

    // Full replace: POST …/sources with replaceSourceId → 201 same id (no preview).
    fireEvent.click(within(root).getByRole('button', { name: 'Replace' }))
    const replaceInput = within(root).getByLabelText('Or replace from file') as HTMLInputElement
    const fullPdf = new File([new Uint8Array([37, 80, 68, 70, 1])], 'full.pdf', {
      type: 'application/pdf',
    })
    fireEvent.change(replaceInput, { target: { files: [fullPdf] } })
    await waitFor(() => {
      expect(
        calls.find(
          (c) =>
            c.method === 'POST' &&
            c.path === `/projects/${PROJECT_ID}/sources` &&
            c.body &&
            typeof c.body === 'object' &&
            (c.body as { name?: string }).name === 'full.pdf',
        )?.body,
      ).toEqual(
        expect.objectContaining({
          kind: 'pdf',
          name: 'full.pdf',
          dataBase64: expect.any(String),
          replaceSourceId: SOURCE_A,
        }),
      )
    })
    await waitFor(() => {
      expect(within(root).getByRole('heading', { level: 3, name: /full\.pdf/ })).toBeTruthy()
    })
    expect(within(root).getByLabelText('Passages').textContent).toMatch(/full replace body/)
    expect(
      calls.some(
        (c) =>
          c.method === 'PATCH' &&
          c.path === `/projects/${PROJECT_ID}/sources/${SOURCE_A}` &&
          c.body &&
          typeof c.body === 'object' &&
          (c.body as { kind?: string }).kind === 'pdf',
      ),
    ).toBe(false)

    fireEvent.click(within(root).getByRole('button', { name: 'Replace' }))
    const partialPdf = new File([new Uint8Array([37, 80, 68, 70, 2])], 'scan-replace.pdf', {
      type: 'application/pdf',
    })
    fireEvent.change(within(root).getByLabelText('Or replace from file'), {
      target: { files: [partialPdf] },
    })
    await waitFor(() => {
      expect(within(root).getByTestId('pdf-partial-preview')).toBeTruthy()
    })
    expect(
      calls
        .filter((c) => c.method === 'POST' && c.path === `/projects/${PROJECT_ID}/sources`)
        .at(-1)?.body,
    ).toEqual(
      expect.objectContaining({
        kind: 'pdf',
        name: 'scan-replace.pdf',
        replaceSourceId: SOURCE_A,
      }),
    )
    fireEvent.click(within(root).getByRole('button', { name: 'Confirm partial source' }))
    await waitFor(() => {
      expect(
        calls.find(
          (c) =>
            c.method === 'POST' &&
            c.path === `/projects/${PROJECT_ID}/sources/preview` &&
            c.body &&
            typeof c.body === 'object' &&
            (c.body as { replaceSourceId?: string }).replaceSourceId === SOURCE_A,
        )?.body,
      ).toEqual({ previewId: PREVIEW_ID, replaceSourceId: SOURCE_A })
    })
    await waitFor(() => {
      expect(
        within(root).getByRole('heading', { level: 3, name: /scan-replace\.pdf/ }),
      ).toBeTruthy()
    })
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
      selection: {
        provider: 'anthropic',
        account: 'claude-1',
        model: 'claude-sonnet-4-5',
      },
    })
    installSourcesFetch()
    render(<ProjectSources project={PROJECT} onBack={() => {}} />)
    const root = await screen.findByTestId('project-sources')
    const notice = await within(root).findByTestId('sources-eligibility-notice')
    expect(notice.textContent).toMatch(/cannot receive source excerpts/i)
    expect(notice.textContent).toMatch(/gpt@example.com/)
    expect(notice.textContent).toMatch(/openai/)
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
        onOpenProjectFocus={() => undefined}
      />,
    )

    const sidebar = screen.getByRole('complementary', { name: 'Chats' })
    fireEvent.click(within(sidebar).getByRole('button', { name: `Actions for ${PROJECT.title}` }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Sources' }))
    expect(onOpenSources).toHaveBeenCalledWith(PROJECT)
  })

  it('exposes Focus and calls onOpenProjectFocus with the project', async () => {
    const onOpenProjectFocus = vi.fn()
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
        onOpenSources={() => {}}
        onOpenProjectFocus={onOpenProjectFocus}
      />,
    )

    const sidebar = screen.getByRole('complementary', { name: 'Chats' })
    fireEvent.click(within(sidebar).getByRole('button', { name: `Actions for ${PROJECT.title}` }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Focus' }))
    expect(onOpenProjectFocus).toHaveBeenCalledWith(PROJECT)
  })
})
