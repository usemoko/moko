import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { AccountList } from '../src/components/account-list'
import { refreshAgentAuth, signOutAgent } from '../src/lib/agent-auth'
import type { ProviderAccount } from '../src/lib/agent-auth'
import { getAgentAuthState, setAgentAuthState } from '../src/lib/agent-auth/state'

const ANTHROPIC_ACCOUNT: ProviderAccount = {
  provider: 'anthropic',
  type: 'oauth',
  key: 'acct-1',
  email: 'learner@example.com',
}
const OPENROUTER_ACCOUNT: ProviderAccount = {
  provider: 'openrouter',
  type: 'api_key',
  key: 'acct-2',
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

interface SidecarOptions {
  accounts: ProviderAccount[]
  logoutFails?: boolean
  statusFailsAfterLogout?: boolean
}

function installSidecar(options: SidecarOptions) {
  let accounts = [...options.accounts]
  let loggedOut = false
  let shared: { provider: string; account: string }[] = []

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = pathOf(input)
    const method = methodOf(input, init)

    if (path === '/auth/logout' && method === 'POST') {
      if (options.logoutFails) {
        return jsonResponse({ error: 'credential store unavailable' }, 500)
      }
      loggedOut = true
      const body = bodyOf(input, init)
      accounts =
        typeof body === 'object' && body !== null && 'provider' in body
          ? accounts.filter((account) => account.provider !== body.provider)
          : []
      return emptyResponse(204)
    }
    if (path === '/auth/status' && method === 'GET') {
      if (loggedOut && options.statusFailsAfterLogout) {
        return jsonResponse({ error: 'sidecar restarting' }, 503)
      }
      return jsonResponse({ accounts, reLogin: [], selection: null })
    }
    if (path === '/auth/providers' && method === 'GET') {
      return jsonResponse({
        providers: [
          { id: 'anthropic', name: 'Claude', authTypes: ['oauth', 'api_key'] },
          { id: 'openrouter', name: 'OpenRouter', authTypes: ['api_key'] },
        ],
      })
    }
    if (path === '/chat-sharing' && method === 'GET') {
      return jsonResponse({ accounts: shared })
    }
    if (path === '/chat-sharing' && method === 'PUT') {
      const body = bodyOf(input, init) as { provider: string; account: string; enabled: boolean }
      shared = body.enabled ? [{ provider: body.provider, account: body.account }] : []
      return jsonResponse({ accounts: shared })
    }
    if (path === '/auth/models' && method === 'GET') {
      return jsonResponse({ providers: [] })
    }
    throw new Error(`unexpected ${method} ${path}`)
  })

  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
})

describe('Agent sign-out', () => {
  beforeEach(() => {
    setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
  })

  it('keeps the local accounts and surfaces the error when logout fails', async () => {
    installSidecar({
      accounts: [ANTHROPIC_ACCOUNT, OPENROUTER_ACCOUNT],
      logoutFails: true,
    })
    await refreshAgentAuth()
    render(<AccountList />)

    expect(screen.getByText(/learner@example\.com/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Sign out of all accounts' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }))

    expect((await screen.findByRole('alert', { hidden: true })).textContent).toContain(
      'credential store unavailable',
    )
    expect(screen.getByText(/learner@example\.com/)).toBeTruthy()
    expect(screen.getByText(/OpenRouter API key/)).toBeTruthy()
    expect(getAgentAuthState().status).toBe('logged-in')
    expect(getAgentAuthState().accounts).toHaveLength(2)
  })

  it('reloads authoritative state after a provider logout, keeping other providers', async () => {
    installSidecar({ accounts: [ANTHROPIC_ACCOUNT, OPENROUTER_ACCOUNT] })
    await refreshAgentAuth()

    await signOutAgent('anthropic')

    const state = getAgentAuthState()
    expect(state.status).toBe('logged-in')
    expect(state.accounts).toEqual([OPENROUTER_ACCOUNT])
  })

  it('surfaces a failed status reload after logout instead of passing stale state off as success', async () => {
    installSidecar({
      accounts: [ANTHROPIC_ACCOUNT],
      statusFailsAfterLogout: true,
    })
    await refreshAgentAuth()
    render(<AccountList />)

    fireEvent.click(screen.getByRole('button', { name: 'Sign out of all accounts' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }))

    expect((await screen.findByRole('alert', { hidden: true })).textContent).toContain(
      'sidecar restarting',
    )
    expect(getAgentAuthState().status).toBe('logged-in')
    expect(getAgentAuthState().accounts).toEqual([ANTHROPIC_ACCOUNT])
  })
})

describe('Chat sharing across accounts', () => {
  it('is off by default and turns on per account', async () => {
    const { fetchMock } = installSidecar({ accounts: [ANTHROPIC_ACCOUNT] })
    await refreshAgentAuth()
    render(<AccountList />)

    const toggle = await screen.findByRole('switch', { name: 'Share chats across accounts' })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(toggle)

    await vi.waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'))
    const put = fetchMock.mock.calls.find(([input, init]) => methodOf(input, init) === 'PUT')
    expect(bodyOf(put![0], put![1])).toEqual({
      provider: 'anthropic',
      account: 'acct-1',
      enabled: true,
    })
  })
})
