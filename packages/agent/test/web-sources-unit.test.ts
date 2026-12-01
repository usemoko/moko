import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import {
  fetchWebSource,
  WEB_SOURCE_FETCH_FAILED,
  WEB_SOURCE_NON_TEXT,
  WEB_SOURCE_SIGN_IN_REQUIRED,
} from '../src/routes/web-source'
import { htmlPage } from './web-sources-helpers'

/**
 * Unit seams for fetchWebSource (#96): success, failure, sign-in, non-text.
 */

afterEach(() => {
  vi.unstubAllGlobals()
})

function stubFetch(impl: (input: RequestInfo | URL, init?: RequestInit) => Response): void {
  vi.stubGlobal('fetch', vi.fn(impl))
}

function htmlOk(title: string, body: string): Response {
  return new Response(htmlPage(title, body), {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  })
}

/**
 * @param {Awaited<ReturnType<typeof fetchWebSource>>} result - fetch result
 * @param {number} before - timestamp before call
 * @returns {void}
 */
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
