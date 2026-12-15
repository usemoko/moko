import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

const invokeMock = vi.fn<(command: string) => Promise<unknown>>()

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (command: string) => invokeMock(command),
}))

const CONNECTION = { url: 'http://127.0.0.1:9911', token: 'synthetic-test-token' }

interface FetchCall {
  url: string
  init?: RequestInit
}

let fetchCalls: FetchCall[]

async function importClient() {
  vi.resetModules()
  return import('../src/lib/agent-client')
}

beforeEach(() => {
  fetchCalls = []
  invokeMock.mockReset()
  vi.stubGlobal('__TAURI_INTERNALS__', {})
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls.push({ url: String(input), init })
      return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } })
    }),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('desktop agent transport', () => {
  it('discovers the connection and sends the token as a Bearer header, never in the URL', async () => {
    invokeMock.mockResolvedValue(CONNECTION)
    const { agentClient, readJson } = await importClient()

    await readJson(agentClient.chats.$get())

    expect(invokeMock).toHaveBeenCalledWith('agent_connection')
    expect(fetchCalls).toHaveLength(1)
    const call = fetchCalls[0]
    expect(call.url).toBe('http://127.0.0.1:9911/chats')
    expect(call.url).not.toContain(CONNECTION.token)
    expect(new Headers(call.init?.headers).get('authorization')).toBe(`Bearer ${CONNECTION.token}`)
  })

  it('passes the caller abort signal through to fetch', async () => {
    invokeMock.mockResolvedValue(CONNECTION)
    const { agentClient, readJson } = await importClient()
    const controller = new AbortController()

    await readJson(agentClient.chats.$get(undefined, { init: { signal: controller.signal } }))

    expect(fetchCalls[0].init?.signal).toBe(controller.signal)
  })

  it('does not cache a discovery failure and retries on the next operation', async () => {
    invokeMock.mockRejectedValueOnce(new Error('agent unavailable'))
    invokeMock.mockResolvedValue(CONNECTION)
    const { agentClient, readJson } = await importClient()

    await expect(readJson(agentClient.chats.$get())).rejects.toThrow(
      /could not discover the local agent connection: agent unavailable/,
    )
    expect(fetchCalls).toHaveLength(0)

    await readJson(agentClient.chats.$get())

    expect(invokeMock).toHaveBeenCalledTimes(2)
    expect(fetchCalls).toHaveLength(1)
    expect(new Headers(fetchCalls[0].init?.headers).get('authorization')).toBe(
      `Bearer ${CONNECTION.token}`,
    )
  })

  it('rejects a discovery without a bearer token instead of downgrading', async () => {
    invokeMock.mockResolvedValue({ url: 'http://127.0.0.1:9911', token: '' })
    const { agentClient, readJson } = await importClient()

    await expect(readJson(agentClient.chats.$get())).rejects.toThrow(
      /did not provide a bearer token/,
    )
    expect(fetchCalls).toHaveLength(0)
  })

  it('reuses one discovered connection across requests, including concurrent first ones', async () => {
    invokeMock.mockResolvedValue(CONNECTION)
    const { agentClient, readJson } = await importClient()

    await Promise.all([readJson(agentClient.chats.$get()), readJson(agentClient.chats.$get())])
    await readJson(agentClient.chats.$get())

    expect(invokeMock).toHaveBeenCalledTimes(1)
    expect(fetchCalls).toHaveLength(3)
  })

  it('rediscovers the connection and retries once when the agent is unreachable', async () => {
    const RELAUNCHED = { url: 'http://127.0.0.1:9922', token: 'relaunched-token' }
    invokeMock.mockResolvedValueOnce(CONNECTION).mockResolvedValueOnce(RELAUNCHED)
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        fetchCalls.push({ url: String(input), init })
        if (String(input).startsWith(CONNECTION.url)) throw new TypeError('Failed to fetch')
        return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } })
      }),
    )
    const { agentClient, readJson } = await importClient()

    await readJson(agentClient.chats.$get())

    expect(invokeMock).toHaveBeenCalledTimes(2)
    expect(fetchCalls.map((call) => call.url)).toEqual([
      'http://127.0.0.1:9911/chats',
      'http://127.0.0.1:9922/chats',
    ])
    expect(new Headers(fetchCalls[1].init?.headers).get('authorization')).toBe(
      `Bearer ${RELAUNCHED.token}`,
    )
  })

  it('does not retry a request the caller aborted', async () => {
    invokeMock.mockResolvedValue(CONNECTION)
    const controller = new AbortController()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        fetchCalls.push({ url: String(input), init })
        controller.abort()
        throw new TypeError('Failed to fetch')
      }),
    )
    const { agentClient, readJson } = await importClient()

    await expect(
      readJson(agentClient.chats.$get(undefined, { init: { signal: controller.signal } })),
    ).rejects.toThrow(/Failed to fetch/)
    expect(fetchCalls).toHaveLength(1)
    expect(invokeMock).toHaveBeenCalledTimes(1)
  })

  it('rejects a non-loopback discovery origin', async () => {
    invokeMock.mockResolvedValue({ url: 'https://example.com', token: 'synthetic-test-token' })
    const { agentClient, readJson } = await importClient()

    await expect(readJson(agentClient.chats.$get())).rejects.toThrow(/invalid loopback origin/)
    expect(fetchCalls).toHaveLength(0)
  })
})
