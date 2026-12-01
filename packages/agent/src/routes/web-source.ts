import { parse } from 'node-html-parser'
import type { HTMLElement } from 'node-html-parser'

/**
 * Public web-page fetch for Project sources (#96). No cookies/credentials.
 * Readable text only; stable errors for failure, sign-in walls, non-text.
 */

/** Stable error when the remote page cannot be retrieved. */
const WEB_SOURCE_FETCH_FAILED = 'Could not fetch that web page'
/** Stable error when the page requires authentication. */
const WEB_SOURCE_SIGN_IN_REQUIRED = 'That web page needs a sign-in'
/** Stable error when the response is not usable text. */
const WEB_SOURCE_NON_TEXT = 'That web page is not readable text'

interface FetchedWebSource {
  name: string
  text: string
  originUrl: string
  fetchedAt: number
}

/**
 * @param {string} url - absolute page URL
 * @returns {string} hostname or last path segment for display
 */
function nameFromUrl(url: string): string {
  try {
    const parsed = new URL(url)
    const leaf = parsed.pathname.split('/').findLast((segment) => segment.length > 0)
    if (leaf !== undefined && leaf !== '/') {
      return decodeURIComponent(leaf.replaceAll('+', ' '))
    }
    return parsed.hostname
  } catch {
    return url
  }
}
function normalizeText(value: string): string {
  return value
    .replaceAll('\u00A0', ' ')
    .replaceAll(/[ \t]+\n/gu, '\n')
    .replaceAll(/\n{3,}/gu, '\n\n')
    .trim()
}
function pathLooksLikeAuth(url: string): boolean {
  try {
    const path = new URL(url).pathname.toLowerCase()
    return /\/(?<auth>login|log-in|signin|sign-in|sign_in|auth|authenticate|session|sso)(?:\/|$)/u.test(
      path,
    )
  } catch {
    return false
  }
}

/**
 * Access-wall copy only — not prose that merely mentions signing in.
 * @param {string} text - page or body sample
 * @returns {boolean} true when the sample is gated behind sign-in
 */
function textLooksLikeAccessWall(text: string): boolean {
  const sample = text.slice(0, 4000).toLowerCase()
  return [
    'sign in to continue',
    'sign in to read',
    'sign in to access',
    'sign in to view',
    'log in to continue',
    'log in to access',
    'log in to read',
    'log in to view',
    'login to continue',
    'please sign in',
    'please log in',
    'you must sign in',
    'you must log in',
    'authentication required',
    'enter your password',
    'forgot password',
    'create an account to',
  ].some((phrase) => sample.includes(phrase))
}
function isClearlyNonTextType(contentType: string): boolean {
  return (
    /^(?:image|audio|video)\//iu.test(contentType) ||
    /application\/(?:pdf|octet-stream|zip|gzip|wasm|ogg)/iu.test(contentType)
  )
}
function isHtmlType(contentType: string): boolean {
  return /text\/html/iu.test(contentType) || /application\/xhtml\+xml/iu.test(contentType)
}
function isPlainTextType(contentType: string): boolean {
  return /text\/plain/iu.test(contentType)
}
function isNonReadableTextType(contentType: string): boolean {
  return /application\//iu.test(contentType) || /text\/(?:css|javascript|csv)/iu.test(contentType)
}
function looksLikeHtmlDocument(body: string): boolean {
  return /^\s*</u.test(body) && /<html[\s>]/iu.test(body)
}
function rethrowStableOrWrap(error_: unknown, fallback: string): never {
  if (
    error_ instanceof Error &&
    (error_.message === WEB_SOURCE_FETCH_FAILED ||
      error_.message === WEB_SOURCE_SIGN_IN_REQUIRED ||
      error_.message === WEB_SOURCE_NON_TEXT)
  ) {
    throw error_
  }
  throw new Error(fallback, { cause: error_ })
}
function parseHttpUrl(url: string): URL {
  try {
    const target = new URL(url)
    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      throw new Error(WEB_SOURCE_FETCH_FAILED)
    }
    return target
  } catch (error_) {
    rethrowStableOrWrap(error_, WEB_SOURCE_FETCH_FAILED)
  }
}

async function getPublicResponse(target: URL): Promise<Response> {
  try {
    const response = await fetch(target.href, {
      method: 'GET',
      redirect: 'follow',
      credentials: 'omit',
      headers: { Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1' },
    })
    if (response.status === 401 || response.status === 403) {
      throw new Error(WEB_SOURCE_SIGN_IN_REQUIRED)
    }
    if (!response.ok) {
      throw new Error(WEB_SOURCE_FETCH_FAILED)
    }
    return response
  } catch (error_) {
    rethrowStableOrWrap(error_, WEB_SOURCE_FETCH_FAILED)
  }
}

async function readResponseBody(response: Response): Promise<string> {
  try {
    return await response.text()
  } catch (error_) {
    throw new Error(WEB_SOURCE_FETCH_FAILED, { cause: error_ })
  }
}
function extractPlainResult(args: {
  body: string
  contentType: string
  originUrl: string
  fetchedAt: number
}): FetchedWebSource {
  const { body, contentType, originUrl, fetchedAt } = args
  if (
    contentType &&
    !isPlainTextType(contentType) &&
    !isHtmlType(contentType) &&
    isNonReadableTextType(contentType)
  ) {
    throw new Error(WEB_SOURCE_NON_TEXT)
  }
  const text = normalizeText(body)
  if (!text) {
    throw new Error(WEB_SOURCE_NON_TEXT)
  }
  if (textLooksLikeAccessWall(text)) {
    throw new Error(WEB_SOURCE_SIGN_IN_REQUIRED)
  }
  return { name: nameFromUrl(originUrl), text, originUrl, fetchedAt }
}
function titleSuggestsSignIn(title: string): boolean {
  const lower = title.toLowerCase()
  return lower.includes('sign in') || lower.includes('log in') || lower.includes('login')
}
function stripNonContent(root: HTMLElement): void {
  for (const node of root.querySelectorAll('script, style, noscript, template, svg')) {
    node.remove()
  }
}
function pickMain(root: HTMLElement): HTMLElement {
  return (
    root.querySelector('article') ??
    root.querySelector('main') ??
    root.querySelector('[role="main"]') ??
    root.querySelector('body') ??
    root
  )
}
function isHtmlSignInWall(args: {
  originUrl: string
  title: string
  hasPassword: boolean
  signInText: string
}): boolean {
  return (
    args.hasPassword ||
    (pathLooksLikeAuth(args.originUrl) && textLooksLikeAccessWall(args.signInText)) ||
    (textLooksLikeAccessWall(args.signInText) && titleSuggestsSignIn(args.title))
  )
}
function htmlBodyText(root: HTMLElement, fallback: string): string {
  return (
    normalizeText(root.querySelector('body')?.structuredText ?? root.structuredText) || fallback
  )
}
function htmlMainText(root: HTMLElement): string {
  const main = pickMain(root)
  return normalizeText(main.structuredText || main.text)
}
function rejectHtmlSignInWall(args: {
  root: HTMLElement
  originUrl: string
  title: string
  body: string
}): void {
  if (
    isHtmlSignInWall({
      originUrl: args.originUrl,
      title: args.title,
      hasPassword: args.root.querySelectorAll('input[type="password"]').length > 0,
      signInText: htmlBodyText(args.root, args.body),
    })
  ) {
    throw new Error(WEB_SOURCE_SIGN_IN_REQUIRED)
  }
}
function extractHtmlResult(args: {
  body: string
  originUrl: string
  fetchedAt: number
}): FetchedWebSource {
  const { body, originUrl, fetchedAt } = args
  const root = parse(body)
  stripNonContent(root)
  const title = normalizeText(root.querySelector('title')?.text ?? '')
  rejectHtmlSignInWall({ root, originUrl, title, body })
  const text = htmlMainText(root)
  if (!text) {
    throw new Error(WEB_SOURCE_NON_TEXT)
  }
  return { name: title || nameFromUrl(originUrl), text, originUrl, fetchedAt }
}
function buildFetchedResult(args: {
  body: string
  contentType: string
  originUrl: string
  fetchedAt: number
}): FetchedWebSource {
  const { body, contentType, originUrl, fetchedAt } = args
  if (pathLooksLikeAuth(originUrl) && textLooksLikeAccessWall(body)) {
    throw new Error(WEB_SOURCE_SIGN_IN_REQUIRED)
  }
  const asHtml =
    isHtmlType(contentType) || (!isPlainTextType(contentType) && looksLikeHtmlDocument(body))
  if (!asHtml) {
    return extractPlainResult({ body, contentType, originUrl, fetchedAt })
  }
  return extractHtmlResult({ body, originUrl, fetchedAt })
}

/**
 * Fetches one public http(s) URL without cookies/credentials and returns
 * readable text plus fetch metadata. Throws {@link Error} with one of the
 * stable {@link WEB_SOURCE_FETCH_FAILED}, {@link WEB_SOURCE_SIGN_IN_REQUIRED},
 * or {@link WEB_SOURCE_NON_TEXT} messages.
 *
 * @param {string} url - absolute http(s) URL to retrieve
 * @returns {Promise<FetchedWebSource>} readable text, name, origin URL, fetch time
 */
async function fetchWebSource(url: string): Promise<FetchedWebSource> {
  const target = parseHttpUrl(url)
  const response = await getPublicResponse(target)
  const contentType = response.headers.get('content-type') ?? ''
  if (contentType && isClearlyNonTextType(contentType)) {
    throw new Error(WEB_SOURCE_NON_TEXT)
  }
  const body = await readResponseBody(response)
  return buildFetchedResult({
    body,
    contentType,
    originUrl: response.url || target.href,
    fetchedAt: Date.now(),
  })
}

export { fetchWebSource, WEB_SOURCE_FETCH_FAILED, WEB_SOURCE_NON_TEXT, WEB_SOURCE_SIGN_IN_REQUIRED }
export type { FetchedWebSource }
