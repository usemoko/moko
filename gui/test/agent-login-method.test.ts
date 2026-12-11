import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { startAgentLogin } from '../src/lib/agent-auth'
import {
  getAgentAuthState,
  setAgentAuthState,
  subscribeAgentAuth,
} from '../src/lib/agent-auth/state'

function sse(event: string, data: unknown): Response {
  return new Response(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`, {
    headers: { 'content-type': 'text/event-stream' },
  })
}

function stubLogin(options: { id: string; label: string }[]) {
  const selections: unknown[] = []
  const prompts: unknown[] = []
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.pathname === '/auth/login/select') {
      const body = input instanceof Request ? await input.text() : String(init?.body)
      selections.push(JSON.parse(body))
      return new Response(null, { status: 204 })
    }
    return sse('select', { message: 'Select login method:', options })
  })
  vi.stubGlobal('fetch', fetchMock)
  const stop = subscribeAgentAuth(() => {
    const prompt = getAgentAuthState().login?.prompt
    if (prompt) prompts.push(prompt)
  })
  return { selections, prompts, stop }
}

afterEach(() => {
  vi.unstubAllGlobals()
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
})

describe('startAgentLogin', () => {
  it('answers the provider’s login-method question with the browser', async () => {
    setAgentAuthState({ status: 'logged-out', accounts: [], reLogin: [] })
    const login = stubLogin([
      { id: 'browser', label: 'Browser login (default)' },
      { id: 'device_code', label: 'Device code login (headless)' },
    ])
    await startAgentLogin('openai-codex', 'oauth')
    login.stop()
    expect(login.selections).toEqual([{ option: 'browser' }])
    expect(login.prompts).toEqual([])
  })

  it('still asks when there is no browser option', async () => {
    setAgentAuthState({ status: 'logged-out', accounts: [], reLogin: [] })
    const login = stubLogin([{ id: 'team', label: 'Team' }])
    await startAgentLogin('openai-codex', 'oauth')
    login.stop()
    expect(login.selections).toEqual([])
    expect(login.prompts).not.toEqual([])
  })
})
