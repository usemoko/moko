import { SidebarProvider } from '@moko/ui/components/sidebar'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { ProjectSources } from '../src/components/project-sources'
import { ShellSlotsProvider, useShellSlotTargets } from '../src/components/shell-slots'
import { setAgentAuthState } from '../src/lib/agent-auth/state'
import type { Project } from '../src/lib/chat'

const PROJECT_ID = '660e8400-e29b-41d4-a716-446655440010'
const CREATED_AT = 1_700_000_000_000

const PROJECT: Project = {
  id: PROJECT_ID,
  title: 'Quorum lab',
  goal: 'Diagnose stale reads',
  path: [],
  nextStep: 'Add a source',
  createdAt: CREATED_AT,
  goalHistory: [{ goal: 'Diagnose stale reads', changedAt: CREATED_AT }],
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function stubFetch(sources: unknown[]) {
  const posts: unknown[] = []
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
    const path = new URL(raw, 'http://127.0.0.1:8788').pathname
    if (path !== `/projects/${PROJECT_ID}/sources`) return json({ error: 'unhandled' }, 500)
    if (method === 'GET') return json({ sources })
    const text = init?.body ?? (input instanceof Request ? await input.text() : '')
    const body = JSON.parse(String(text)) as { kind: string; name: string; text: string }
    posts.push(body)
    return json({ source: { id: 'new', name: body.name, kind: body.kind, passages: [] } }, 201)
  })
  vi.stubGlobal('fetch', fetchMock)
  return posts
}

function Harness({ onSwitch }: { onSwitch: () => void }) {
  const { elements, refs } = useShellSlotTargets()
  return (
    <SidebarProvider>
      <div ref={refs.header} />
      <ShellSlotsProvider elements={elements}>
        <ProjectSources project={PROJECT} onProject={() => {}} onSwitchAccount={onSwitch} />
      </ShellSlotsProvider>
      <div ref={refs.panel} />
    </SidebarProvider>
  )
}

function renderScreen(onSwitch: () => void = () => {}) {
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
  return render(<Harness onSwitch={onSwitch} />)
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
})

describe('sources screen', () => {
  it('shows only the fields of the active add tab', async () => {
    stubFetch([])
    renderScreen()
    fireEvent.click(
      (await screen.findAllByRole('button', { name: /^(Add source|Add a link or notes)$/u }))[0]!,
    )
    const dialog = await screen.findByRole('dialog')

    expect(within(dialog).getByLabelText('Choose a file')).toBeTruthy()
    expect(within(dialog).queryByLabelText('Web page URL')).toBeNull()
    expect(within(dialog).queryByLabelText('Pasted text')).toBeNull()

    fireEvent.click(within(dialog).getByRole('tab', { name: 'Link' }))
    expect(within(dialog).getByLabelText('Web page URL')).toBeTruthy()
    expect(within(dialog).queryByLabelText('Choose a file')).toBeNull()
    expect(within(dialog).getByRole('button', { name: 'Add from URL' })).toBeTruthy()

    fireEvent.click(within(dialog).getByRole('tab', { name: 'Paste' }))
    expect(within(dialog).getByLabelText('Pasted text')).toBeTruthy()
    expect(within(dialog).queryByLabelText('Web page URL')).toBeNull()
    expect(within(dialog).getByRole('button', { name: 'Save pasted text' })).toBeTruthy()
  })

  it('creates a source from a dropped file', async () => {
    const posts = stubFetch([])
    renderScreen()
    const zone = await screen.findByTestId('sources-dropzone')
    const file = new File(['dropped body'], 'dropped.md', { type: 'text/markdown' })
    fireEvent.drop(zone, { dataTransfer: { files: [file] } })
    await waitFor(() => {
      expect(posts[0]).toEqual({ kind: 'file', name: 'dropped.md', text: 'dropped body' })
    })
  })

  it('shows host, fetched date and unreadable pages in the row meta', async () => {
    stubFetch([
      {
        id: '770e8400-e29b-41d4-a716-446655440020',
        name: 'Paper',
        kind: 'url',
        originUrl: 'https://example.com/a/b',
        fetchedAt: CREATED_AT,
        unreadablePages: [2, 3],
      },
    ])
    renderScreen()
    const list = await screen.findByRole('list', { name: 'Source list' })
    expect(list.textContent).toMatch(/Web page · example\.com · Fetched /)
    expect(list.textContent).toMatch(/2 pages unreadable/)
  })

  it('offers Manage accounts on the eligibility alert', async () => {
    setAgentAuthState({
      status: 'logged-in',
      accounts: [
        {
          provider: 'anthropic',
          type: 'oauth',
          key: 'c1',
          email: 'a@b.c',
          groundingEligible: false,
        } as never,
      ],
      reLogin: [],
      selection: { provider: 'anthropic', account: 'c1', model: 'claude-sonnet-4-5' },
    })
    stubFetch([])
    const onSwitch = vi.fn()
    renderScreen(onSwitch)
    const alert = await screen.findByTestId('sources-eligibility-notice')
    fireEvent.click(within(alert).getByRole('button', { name: 'Manage accounts' }))
    expect(onSwitch).toHaveBeenCalledTimes(1)
  })
})
