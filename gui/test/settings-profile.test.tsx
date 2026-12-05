import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { setAgentAuthState } from '../src/lib/agent-auth/state'
import { openExternal } from '../src/lib/open-external'
import { renderApp } from './render-app'

vi.mock('../src/lib/open-external', () => ({ openExternal: vi.fn(async () => {}) }))

interface Sent {
  method: string
  path: string
  body: unknown
}

const STATED = {
  id: 'aaaa1111',
  kind: 'stated',
  text: 'Five years writing Go services',
  state: 'active',
  category: 'background',
  dialLink: { dial: 'guidance', level: 'worked_example' },
  evidence: [],
  createdAt: 1,
  freshAt: 1,
}
const TENTATIVE = {
  id: 'bbbb2222',
  kind: 'observed',
  text: 'Asks for code after prose',
  state: 'tentative',
  confidence: 'tentative',
  evidence: [{ kind: 'message', chatId: 'c1', chatTitle: 'Raft basics', excerpt: 'show me code' }],
  createdAt: 2,
  freshAt: 2,
}
const MERGED = {
  id: 'cccc3333',
  kind: 'observed',
  text: 'New to SQL but handles joins with an example',
  state: 'active',
  confidence: 'supported',
  evidence: [],
  mergedFrom: [
    { id: 'dddd4444', kind: 'stated', text: 'New to SQL' },
    { id: 'eeee5555', kind: 'observed', text: 'Wants worked examples first' },
  ],
  createdAt: 3,
  freshAt: 3,
}
const STALE = {
  id: 'ffff6666',
  kind: 'stated',
  text: 'Prefers short answers',
  state: 'stale',
  category: 'preference',
  evidence: [],
  createdAt: 4,
  freshAt: 4,
}

function profile(overrides: Record<string, unknown> = {}) {
  return {
    paused: false,
    entries: [STATED, TENTATIVE, MERGED, STALE],
    statedCap: 12,
    observedCap: 8,
    pruneRequired: false,
    ...overrides,
  }
}

let current: ReturnType<typeof profile>
let sent: Sent[]

function json(body: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function stubFetch(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const path = new URL(raw, 'http://127.0.0.1:8788').pathname
      const method = (init?.method ?? 'GET').toUpperCase()
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined
      if (path.startsWith('/profile')) sent.push({ method, path, body })
      if (path === '/profile' && method === 'GET') return json(current)
      if (path === '/profile' && method === 'PATCH') {
        current = { ...current, ...(body as object) }
        return json(current)
      }
      if (path === '/profile/entries' && method === 'POST') {
        return json({ ...STATED, id: 'gggg7777', text: (body as { text: string }).text }, 201)
      }
      if (path.startsWith('/profile/entries/') && method === 'PATCH') {
        return json({ ...STATED, ...(body as object) })
      }
      if (path.startsWith('/profile/entries/') && method === 'DELETE') return json(null, 204)
      if (path.endsWith('/dismiss')) return json(null, 204)
      if (path.endsWith('/confirm')) return json({ ...STALE, state: 'active' })
      if (path.endsWith('/unmerge')) return json(current)
      const bodies: Record<string, unknown> = {
        '/auth/status': { accounts: [], reLogin: [], selection: null },
        '/chats': { chats: [] },
        '/projects': { projects: [] },
        '/teaching/constitution': { version: 'constitution-v1', principles: [] },
      }
      return json(bodies[path] ?? { providers: [] })
    }),
  )
}

beforeEach(() => {
  current = profile()
  sent = []
  stubFetch()
  setAgentAuthState({
    status: 'logged-in',
    accounts: [{ provider: 'anthropic', type: 'oauth', key: 'a1', email: 'me@example.com' }],
    reLogin: [],
    selection: { provider: 'anthropic', account: 'a1', model: 'claude-sonnet-5-5' },
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.mocked(openExternal).mockClear()
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
})

async function openProfile() {
  renderApp('/settings?tab=teaching')
  const section = await screen.findByRole('region', { name: 'Learner profile' })
  await within(section).findByRole('switch', { name: 'Use my profile in teaching' })
  return section
}

function entryRow(text: string): HTMLElement {
  return screen.getByText(text).closest('li')!
}

describe('Settings › Learner profile (#140)', () => {
  it('shows each entry with its kind, state, sources and dial link', async () => {
    await openProfile()
    const stated = entryRow('Five years writing Go services')
    expect(within(stated).getByText('Stated')).toBeTruthy()
    expect(within(stated).getByText('Background')).toBeTruthy()
    expect(within(stated).getByText(/Sets Problem guidance: Worked example first/)).toBeTruthy()

    const tentative = entryRow('Asks for code after prose')
    expect(within(tentative).getByText('Observed')).toBeTruthy()
    expect(within(tentative).getByText('Tentative')).toBeTruthy()
    expect(within(tentative).getByText(/Raft basics/)).toBeTruthy()
    expect(within(tentative).getByText(/show me code/)).toBeTruthy()

    const merged = entryRow('New to SQL but handles joins with an example')
    expect(within(merged).getByText(/Merged from/)).toBeTruthy()
    expect(within(merged).getByText(/Wants worked examples first/)).toBeTruthy()

    expect(within(entryRow('Prefers short answers')).getByText('Stale')).toBeTruthy()
  })

  it('names the Selected provider account and links its training settings', async () => {
    const section = await openProfile()
    expect(
      within(section).getByText(/Active entries go to me@example\.com \(Claude\) with every turn/),
    ).toBeTruthy()
    fireEvent.click(within(section).getByRole('button', { name: 'Claude training settings' }))
    expect(openExternal).toHaveBeenCalledWith('https://claude.ai/settings/data-privacy-controls')
  })

  it('pauses and resumes the profile with one switch', async () => {
    const section = await openProfile()
    const toggle = within(section).getByRole('switch', { name: 'Use my profile in teaching' })
    fireEvent.click(toggle)
    await waitFor(() =>
      expect(sent).toContainEqual({ method: 'PATCH', path: '/profile', body: { paused: true } }),
    )
    expect(await within(section).findByText('Paused')).toBeTruthy()
  })

  it('sends the right request for each entry action', async () => {
    await openProfile()
    fireEvent.click(
      within(entryRow('Asks for code after prose')).getByRole('button', { name: 'Dismiss' }),
    )
    fireEvent.click(
      within(entryRow('New to SQL but handles joins with an example')).getByRole('button', {
        name: 'Undo merge',
      }),
    )
    fireEvent.click(
      within(entryRow('Prefers short answers')).getByRole('button', { name: 'Reconfirm' }),
    )
    fireEvent.click(
      within(entryRow('Five years writing Go services')).getByRole('button', { name: 'Delete' }),
    )
    await waitFor(() =>
      expect(sent).toEqual(
        expect.arrayContaining([
          { method: 'POST', path: '/profile/entries/bbbb2222/dismiss', body: undefined },
          { method: 'POST', path: '/profile/entries/cccc3333/unmerge', body: undefined },
          { method: 'POST', path: '/profile/entries/ffff6666/confirm', body: undefined },
          { method: 'DELETE', path: '/profile/entries/aaaa1111', body: undefined },
        ]),
      ),
    )
    expect(
      within(entryRow('Five years writing Go services')).queryByRole('button', { name: 'Dismiss' }),
    ).toBeNull()
  })

  it('edits an entry and its dial link', async () => {
    await openProfile()
    const row = entryRow('Five years writing Go services')
    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }))
    fireEvent.change(within(row).getByRole('textbox', { name: 'Entry text' }), {
      target: { value: 'Six years writing Go services' },
    })
    fireEvent.change(within(row).getByRole('combobox', { name: 'Teaching dial level' }), {
      target: { value: '' },
    })
    fireEvent.change(within(row).getByRole('combobox', { name: 'Kind of entry' }), {
      target: { value: 'interest' },
    })
    fireEvent.click(within(row).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(sent).toContainEqual({
        method: 'PATCH',
        path: '/profile/entries/aaaa1111',
        body: { text: 'Six years writing Go services', category: 'interest', dialLink: null },
      }),
    )
  })

  it('adds an entry directly with an optional dial link', async () => {
    const section = await openProfile()
    fireEvent.change(within(section).getByRole('textbox', { name: 'New entry' }), {
      target: { value: 'Always start with a worked example' },
    })
    fireEvent.change(
      within(section).getByRole('combobox', { name: 'New entry Teaching dial level' }),
      {
        target: { value: 'guidance:worked_example' },
      },
    )
    fireEvent.change(within(section).getByRole('combobox', { name: 'New entry kind' }), {
      target: { value: 'background' },
    })
    fireEvent.click(within(section).getByRole('button', { name: 'Add entry' }))
    await waitFor(() =>
      expect(sent).toContainEqual({
        method: 'POST',
        path: '/profile/entries',
        body: {
          text: 'Always start with a worked example',
          category: 'background',
          dialLink: { dial: 'guidance', level: 'worked_example' },
        },
      }),
    )
  })

  it('asks to prune when Stated entries are over the cap', async () => {
    current = profile({ pruneRequired: true })
    const section = await openProfile()
    expect(within(section).getByText(/more than 12 Stated entries/)).toBeTruthy()
  })
})
