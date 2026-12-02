import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import {
  fetchWebSource,
  setWebSourceNetworkForTests,
  WEB_SOURCE_FETCH_FAILED,
  WEB_SOURCE_NON_TEXT,
  WEB_SOURCE_SIGN_IN_REQUIRED,
} from '../src/routes/web-source'
import { htmlPage, stubWebSourceFetch } from './web-sources-helpers'

afterEach(() => {
  setWebSourceNetworkForTests(undefined)
  vi.unstubAllGlobals()
})

function stubFetch(impl: (input: RequestInfo | URL, init?: RequestInit) => Response): void {
  stubWebSourceFetch()
  vi.stubGlobal('fetch', vi.fn(impl))
}

function htmlOk(title: string, body: string): Response {
  return new Response(htmlPage(title, body), {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  })
}

function expectSuccessfulFetch(
  result: {
    name: string
    text: string
    originUrl: string
    fetchedAt: number
  },
  before: number,
): void {
  expect(result.name).toBe('Quorum writes')
  expect(result.text).toContain('First line.')
  expect(result.text).toContain('Second line.')
  expect(result.originUrl).toBe('https://example.com/posts/quorum')
  expect(result.fetchedAt).toBeGreaterThanOrEqual(before)
  expect(result.fetchedAt).toBeLessThanOrEqual(Date.now())
}

describe('fetchWebSource success (#96)', () => {
  it('returns readable text, name, originUrl and fetchedAt without credentials', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.credentials).toBe('omit')
      expect(String(input)).toBe('https://example.com/posts/quorum')
      return htmlOk('Quorum writes', '<article><p>First line.</p><p>Second line.</p></article>')
    })
    vi.stubGlobal('fetch', fetchMock)
    stubWebSourceFetch()
    const before = Date.now()
    const result = await fetchWebSource('https://example.com/posts/quorum')
    expectSuccessfulFetch(result, before)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('fetchWebSource network failure (#96)', () => {
  it('rejects network and non-OK failures with a stable message', async () => {
    stubFetch(() => {
      throw new TypeError('fetch failed')
    })
    await expect(fetchWebSource('https://example.com/down')).rejects.toThrow(
      WEB_SOURCE_FETCH_FAILED,
    )
    stubFetch(() => new Response('nope', { status: 500 }))
    await expect(fetchWebSource('https://example.com/500')).rejects.toThrow(WEB_SOURCE_FETCH_FAILED)
  })
})

describe('fetchWebSource sign-in (#96)', () => {
  it('rejects sign-in walls with a stable message', async () => {
    stubFetch(() =>
      htmlOk(
        'Sign in',
        '<form action="/login"><label>Email</label><input type="password" name="password" /><button>Log in</button><p>Forgot password</p></form>',
      ),
    )
    await expect(fetchWebSource('https://example.com/article')).rejects.toThrow(
      WEB_SOURCE_SIGN_IN_REQUIRED,
    )
    stubFetch(() => new Response('login required', { status: 401 }))
    await expect(fetchWebSource('https://example.com/private')).rejects.toThrow(
      WEB_SOURCE_SIGN_IN_REQUIRED,
    )
  })
})

describe('fetchWebSource public login discussion (#96)', () => {
  it('accepts public prose that mentions sign-in without an access wall', async () => {
    stubFetch(() =>
      htmlOk(
        'OAuth login patterns',
        '<article><p>Users often sign in and log in when apps use OAuth.</p><p>That discussion is public documentation, not a gate.</p></article>',
      ),
    )
    const result = await fetchWebSource('https://example.com/guides/oauth-login')
    expect(result.text).toMatch(/Users often sign in and log in/u)
    expect(result.name).toBe('OAuth login patterns')
  })
})

describe('fetchWebSource non-text (#96)', () => {
  it('rejects non-text content with a stable message', async () => {
    stubFetch(
      () =>
        new Response(new Uint8Array([0, 1, 2]), {
          status: 200,
          headers: { 'content-type': 'application/pdf' },
        }),
    )
    await expect(fetchWebSource('https://example.com/doc.pdf')).rejects.toThrow(WEB_SOURCE_NON_TEXT)
  })
})

describe('public destination enforcement', () => {
  it.each([
    'http://127.0.0.1/',
    'http://2130706433/',
    'http://10.1.2.3/',
    'http://169.254.169.254/',
    'http://[::1]/',
    'http://[fc00::1]/',
    'http://[::ffff:127.0.0.1]/',
    'https://user:password@example.com/',
  ])('refuses %s before connecting', async (url) => {
    const transport = vi.fn()
    setWebSourceNetworkForTests({
      resolve: async () => [{ address: '8.8.8.8', family: 4 }],
      transport,
    })
    await expect(fetchWebSource(url)).rejects.toThrow(WEB_SOURCE_FETCH_FAILED)
    expect(transport).not.toHaveBeenCalled()
  })

  it.each([
    { addresses: [{ address: '192.168.0.1', family: 4 }] },
    {
      addresses: [
        { address: '8.8.8.8', family: 4 },
        { address: '::ffff:7f00:1', family: 6 },
      ],
    },
    { addresses: [{ address: 'fe80::1', family: 6 }] },
  ])('rejects private DNS results $addresses', async ({ addresses }) => {
    const transport = vi.fn()
    setWebSourceNetworkForTests({ resolve: async () => addresses, transport })
    await expect(fetchWebSource('https://example.com/')).rejects.toThrow(WEB_SOURCE_FETCH_FAILED)
    expect(transport).not.toHaveBeenCalled()
  })

  it('pins validated addresses and revalidates redirects', async () => {
    const resolve = vi.fn(async (hostname: string) =>
      hostname === 'example.com'
        ? [{ address: '8.8.8.8', family: 4 }]
        : [{ address: '10.0.0.1', family: 4 }],
    )
    const cancel = vi.fn()
    const transport = vi.fn(
      async (_target: URL, init: { pinned: { address: string; family: number }[] }) => {
        expect(init.pinned).toEqual([{ address: '8.8.8.8', family: 4 }])
        return new Response(new ReadableStream({ cancel }), {
          status: 302,
          headers: { location: 'http://internal.example/' },
        })
      },
    )
    setWebSourceNetworkForTests({ resolve, transport })
    await expect(fetchWebSource('https://example.com/')).rejects.toThrow(WEB_SOURCE_FETCH_FAILED)
    expect(transport).toHaveBeenCalledTimes(1)
    expect(cancel).toHaveBeenCalled()
    expect(resolve).toHaveBeenCalledTimes(2)
  })

  it('rejects credentials in redirect locations', async () => {
    const transport = vi.fn(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: 'https://user:password@example.com/' },
        }),
    )
    setWebSourceNetworkForTests({
      resolve: async () => [{ address: '8.8.8.8', family: 4 }],
      transport,
    })
    await expect(fetchWebSource('https://example.com/')).rejects.toThrow(WEB_SOURCE_FETCH_FAILED)
    expect(transport).toHaveBeenCalledTimes(1)
  })

  it('limits redirect chains', async () => {
    const transport = vi.fn(
      async () => new Response(null, { status: 302, headers: { location: '/' } }),
    )
    setWebSourceNetworkForTests({
      resolve: async () => [{ address: '8.8.8.8', family: 4 }],
      transport,
    })
    await expect(fetchWebSource('https://example.com/')).rejects.toThrow(WEB_SOURCE_FETCH_FAILED)
    expect(transport).toHaveBeenCalledTimes(6)
  })

  it('cancels a body exceeding the streaming byte limit', async () => {
    const cancel = vi.fn()
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(1024 * 1024))
      },
      cancel,
    })
    setWebSourceNetworkForTests({
      resolve: async () => [{ address: '8.8.8.8', family: 4 }],
      transport: async () => new Response(body, { headers: { 'content-type': 'text/plain' } }),
    })
    await expect(fetchWebSource('https://example.com/')).rejects.toThrow(WEB_SOURCE_FETCH_FAILED)
    expect(cancel).toHaveBeenCalled()
  })
})
