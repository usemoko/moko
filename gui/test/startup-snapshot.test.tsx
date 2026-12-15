import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { getAgentAuthState, setAgentAuthState } from '../src/lib/agent-auth/state'
import { isRecordList, readSnapshot, writeSnapshot } from '../src/lib/startup-snapshot'
import { renderApp } from './render-app'

const CHAT_ID = '550e8400-e29b-41d4-a716-446655440000'
const CREATED_AT = 1_700_000_000_000
const CACHED_CHAT = { id: CHAT_ID, title: 'Cached chat title', createdAt: CREATED_AT }
const LOGGED_IN = {
  status: 'logged-in' as const,
  accounts: [{ provider: 'anthropic', type: 'oauth' as const, key: 'a', email: 'l@example.com' }],
  reLogin: [],
  selection: { provider: 'anthropic', account: 'a', model: 'm' },
}

function json(data: unknown): Response {
  return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })
}

function installSidecar(catalog: Promise<{ chats: unknown[] }>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const path = new URL(raw, 'http://127.0.0.1:8788').pathname
      if (path === '/chats') return json(await catalog)
      if (path === '/projects') return json({ projects: [] })
      if (path === '/auth/status') {
        return json({ accounts: LOGGED_IN.accounts, reLogin: [], selection: LOGGED_IN.selection })
      }
      if (path === '/auth/providers') return json({ providers: [] })
      if (path === '/auth/models') return json({ providers: [] })
      return new Response(JSON.stringify({ error: 'unhandled' }), { status: 404 })
    }),
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
})

describe('startup snapshot', () => {
  it('round-trips data written by this build', () => {
    writeSnapshot('moko:test', [{ id: 'a' }])
    expect(readSnapshot('moko:test', isRecordList)).toEqual([{ id: 'a' }])
  })

  it('discards a snapshot from another build, or one that fails its check', () => {
    localStorage.setItem('moko:test', JSON.stringify({ build: 'older-build', data: [{ id: 'a' }] }))
    expect(readSnapshot('moko:test', isRecordList)).toBeUndefined()
    expect(localStorage.getItem('moko:test')).toBeNull()

    writeSnapshot('moko:test', [{ name: 'no id' }])
    expect(readSnapshot('moko:test', isRecordList)).toBeUndefined()

    localStorage.setItem('moko:test', '{not json')
    expect(readSnapshot('moko:test', isRecordList)).toBeUndefined()
  })

  it('shows cached chats before the sidecar answers, then replaces them', async () => {
    writeSnapshot('moko.catalog', { chats: [CACHED_CHAT], projects: [] })
    setAgentAuthState(LOGGED_IN)
    let answer: (value: { chats: unknown[] }) => void = () => undefined
    installSidecar(new Promise((resolve) => (answer = resolve)))

    renderApp('/')

    const recent = await screen.findByRole('region', { name: 'Recent chats' })
    expect(within(recent).getByText('Cached chat title')).toBeTruthy()

    answer({ chats: [{ ...CACHED_CHAT, title: 'Fresh chat title' }] })
    await within(recent).findByText('Fresh chat title')
    expect(within(recent).queryByText('Cached chat title')).toBeNull()
    await waitFor(() => expect(localStorage.getItem('moko.catalog')).toContain('Fresh chat title'))
  })

  it('remembers a signed-in state and forgets it on sign-out', () => {
    setAgentAuthState(LOGGED_IN)
    expect(localStorage.getItem('moko.agent-auth')).toContain('"status":"logged-in"')

    setAgentAuthState({ ...getAgentAuthState(), status: 'logged-out', accounts: [] })
    expect(localStorage.getItem('moko.agent-auth')).toBeNull()
  })

  it('clears the auth, catalog and home pre-paint snapshots on sign-out', () => {
    setAgentAuthState(LOGGED_IN)
    writeSnapshot('moko.catalog', { chats: [CACHED_CHAT], projects: [] })
    writeSnapshot('moko.home-prepaint', '<main>Home</main>')

    setAgentAuthState({ ...getAgentAuthState(), status: 'logged-out', accounts: [] })

    for (const key of ['moko.agent-auth', 'moko.catalog', 'moko.home-prepaint']) {
      expect(localStorage.getItem(key)).toBeNull()
    }
  })
})
