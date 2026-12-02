import { lookup as dnsLookup } from 'node:dns/promises'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { isIP } from 'node:net'
import type { LookupFunction } from 'node:net'
import { Readable } from 'node:stream'

import { parse } from 'node-html-parser'
import type { HTMLElement } from 'node-html-parser'

const WEB_SOURCE_FETCH_FAILED = 'Could not fetch that web page'
const WEB_SOURCE_SIGN_IN_REQUIRED = 'That web page needs a sign-in'
const WEB_SOURCE_NON_TEXT = 'That web page is not readable text'

const WEB_SOURCE_MAX_REDIRECTS = 5
const WEB_SOURCE_MAX_BODY_BYTES = 2 * 1024 * 1024
const WEB_SOURCE_TIMEOUT_MS = 20_000
const WEB_SOURCE_ACCEPT = 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1'

interface FetchedWebSource {
  name: string
  text: string
  originUrl: string
  fetchedAt: number
}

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

interface ResolvedAddress {
  address: string
  family: number
}

type WebSourceResolver = (hostname: string) => Promise<ResolvedAddress[]>
type WebSourceTransport = (
  target: URL,
  init: { signal: AbortSignal; pinned: ResolvedAddress[] },
) => Promise<Response>

interface WebSourceNetworkOverrides {
  resolve?: WebSourceResolver
  transport?: WebSourceTransport
}

let networkOverrides: WebSourceNetworkOverrides | undefined

function setWebSourceNetworkForTests(overrides: WebSourceNetworkOverrides | undefined): void {
  networkOverrides = overrides
}

function isPublicIpv4(address: string): boolean {
  const octets = address.split('.').map((part) => Number(part))
  if (octets.length !== 4 || octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) {
    return false
  }
  const [a, b, c] = octets
  if (a === undefined || b === undefined || c === undefined) return false
  if (a === 0 || a === 10 || a === 127) return false
  if (a === 100 && b >= 64 && b <= 127) return false
  if (a === 169 && b === 254) return false
  if (a === 172 && b >= 16 && b <= 31) return false
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false
  if (a === 192 && b === 88 && c === 99) return false
  if (a === 192 && b === 168) return false
  if (a === 198 && (b === 18 || b === 19)) return false
  if (a === 198 && b === 51 && c === 100) return false
  if (a === 203 && b === 0 && c === 113) return false
  if (a >= 224) return false
  return true
}
function expandIpv6(address: string): number[] | undefined {
  const bare = address.split('%')[0] ?? ''
  if (bare.includes('.')) {
    const lastColon = bare.lastIndexOf(':')
    const v4 = bare
      .slice(lastColon + 1)
      .split('.')
      .map((part) => Number(part))
    if (v4.length !== 4 || v4.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) {
      return undefined
    }
    const [a, b, c, d] = v4
    if (a === undefined || b === undefined || c === undefined || d === undefined) return undefined
    const hi = ((a << 8) | b).toString(16)
    const lo = ((c << 8) | d).toString(16)
    return expandIpv6(`${bare.slice(0, lastColon)}:${hi}:${lo}`)
  }
  const halves = bare.split('::')
  if (halves.length > 2) return undefined
  const head = halves[0] ? halves[0].split(':') : []
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  if (halves.length === 1 && head.length !== 8) return undefined
  const missing = 8 - head.length - tail.length
  if (missing < 0 || (halves.length === 2 && missing < 1)) return undefined
  const groups = [...head, ...Array.from({ length: missing }, () => '0'), ...tail]
  const words = groups.map((group) => (/^[0-9a-f]{1,4}$/iu.test(group) ? parseInt(group, 16) : NaN))
  if (words.some((word) => Number.isNaN(word))) return undefined
  return words
}
function isPublicIpv6(address: string): boolean {
  const words = expandIpv6(address)
  if (!words) return false
  const [w0, w1, w2, w3, w4, w5, w6, w7] = words
  if (
    w0 === undefined ||
    w1 === undefined ||
    w2 === undefined ||
    w3 === undefined ||
    w4 === undefined ||
    w5 === undefined ||
    w6 === undefined ||
    w7 === undefined
  )
    return false
  const embeddedV4 = `${w6 >> 8}.${w6 & 0xff}.${w7 >> 8}.${w7 & 0xff}`
  if (w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0) {
    if (w4 !== 0) return false
    if (w5 === 0) return false
    if (w5 === 0xffff) return isPublicIpv4(embeddedV4)
    return false
  }
  if ((w0 & 0xe000) !== 0x2000) return false
  if (w0 === 0x2001 && (w1 & 0xfe00) === 0) return false
  if (w0 === 0x2001 && w1 === 0x0db8) return false
  if (w0 === 0x2002) return false
  if (w0 === 0x3fff && (w1 & 0xf000) === 0) return false
  return true
}
function isPublicAddress(address: string): boolean {
  const bare = address.replace(/^\[|\]$/gu, '')
  const family = isIP(bare)
  if (family === 4) return isPublicIpv4(bare)
  if (family === 6) return isPublicIpv6(bare)
  return false
}

async function defaultResolve(hostname: string): Promise<ResolvedAddress[]> {
  const bare = hostname.replace(/^\[|\]$/gu, '')
  const family = isIP(bare)
  if (family !== 0) return [{ address: bare, family }]
  return dnsLookup(bare, { all: true, verbatim: true })
}
async function raceWithAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) throw signal.reason
  const { promise: aborted, reject } = Promise.withResolvers<never>()
  const onAbort = (): void => reject(signal.reason)
  signal.addEventListener('abort', onAbort, { once: true })
  try {
    return await Promise.race([promise, aborted])
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}
async function resolvePublicAddresses(
  target: URL,
  signal: AbortSignal,
): Promise<ResolvedAddress[]> {
  const bare = target.hostname.replace(/^\[|\]$/gu, '')
  const family = isIP(bare)
  const resolve = networkOverrides?.resolve ?? defaultResolve
  const resolved = family ? [{ address: bare, family }] : await raceWithAbort(resolve(bare), signal)
  if (resolved.length === 0 || resolved.some((entry) => !isPublicAddress(entry.address))) {
    throw new Error(WEB_SOURCE_FETCH_FAILED)
  }
  return resolved
}
function assertNoEmbeddedCredentials(target: URL): void {
  if (target.username !== '' || target.password !== '') {
    throw new Error(WEB_SOURCE_FETCH_FAILED)
  }
}
function pinnedLookup(pinned: ResolvedAddress[]): LookupFunction {
  const first = pinned[0]
  if (first === undefined) throw new Error(WEB_SOURCE_FETCH_FAILED)
  return ((
    _hostname: string,
    options: { all?: boolean },
    callback: (...args: unknown[]) => void,
  ) => {
    if (options.all === true) {
      callback(null, pinned)
    } else {
      callback(null, first.address, first.family)
    }
  }) as LookupFunction
}

function nodeTransport(
  target: URL,
  init: { signal: AbortSignal; pinned: ResolvedAddress[] },
): Promise<Response> {
  const {
    promise,
    resolve: resolveResponse,
    reject: rejectResponse,
  } = Promise.withResolvers<Response>()
  const requestFn = target.protocol === 'https:' ? httpsRequest : httpRequest
  const req = requestFn(
    target,
    {
      method: 'GET',
      headers: { Accept: WEB_SOURCE_ACCEPT },
      signal: init.signal,
      agent: false,
      lookup: pinnedLookup(init.pinned),
    },
    (res) => {
      const headers = new Headers()
      for (const [name, value] of Object.entries(res.headers)) {
        if (value !== undefined) {
          headers.set(name, Array.isArray(value) ? value.join(', ') : value)
        }
      }
      const status = res.statusCode ?? 500
      const stream =
        status === 204 || status === 205 || status === 304
          ? null
          : (Readable.toWeb(res) as ReadableStream<Uint8Array>)
      try {
        resolveResponse(
          new Response(stream, { status, statusText: res.statusMessage ?? '', headers }),
        )
      } catch (error_) {
        res.destroy()
        rejectResponse(error_)
      }
    },
  )
  req.on('error', rejectResponse)
  req.end()
  return promise
}

function isRedirectStatus(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308
}
function cancelResponseBody(response: Response): void {
  void response.body?.cancel().catch(() => {})
}
async function fetchHop(target: URL, signal: AbortSignal): Promise<Response> {
  assertNoEmbeddedCredentials(target)
  const pinned = await resolvePublicAddresses(target, signal)
  const transport = networkOverrides?.transport ?? nodeTransport
  try {
    return await raceWithAbort(transport(target, { signal, pinned }), signal)
  } catch (error_) {
    rethrowStableOrWrap(error_, WEB_SOURCE_FETCH_FAILED)
  }
}
async function finalizeResponse(
  response: Response,
  target: URL,
  signal: AbortSignal,
): Promise<FetchedWebSource> {
  if (response.status === 401 || response.status === 403) {
    cancelResponseBody(response)
    throw new Error(WEB_SOURCE_SIGN_IN_REQUIRED)
  }
  if (!response.ok) {
    cancelResponseBody(response)
    throw new Error(WEB_SOURCE_FETCH_FAILED)
  }
  const contentType = response.headers.get('content-type') ?? ''
  if (contentType && isClearlyNonTextType(contentType)) {
    cancelResponseBody(response)
    throw new Error(WEB_SOURCE_NON_TEXT)
  }
  const declaredLength = Number(response.headers.get('content-length'))
  if (Number.isFinite(declaredLength) && declaredLength > WEB_SOURCE_MAX_BODY_BYTES) {
    cancelResponseBody(response)
    throw new Error(WEB_SOURCE_FETCH_FAILED)
  }
  const body = await readResponseBody(response, signal)
  return buildFetchedResult({ body, contentType, originUrl: target.href, fetchedAt: Date.now() })
}

async function readResponseBody(response: Response, signal: AbortSignal): Promise<string> {
  const stream = response.body
  if (stream === null) return ''
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await raceWithAbort(reader.read(), signal)
      if (done) break
      if (value !== undefined) {
        total += value.byteLength
        if (total > WEB_SOURCE_MAX_BODY_BYTES) {
          throw new Error(WEB_SOURCE_FETCH_FAILED)
        }
        chunks.push(value)
      }
    }
  } catch (error_) {
    void reader.cancel().catch(() => {})
    rethrowStableOrWrap(error_, WEB_SOURCE_FETCH_FAILED)
  } finally {
    reader.releaseLock()
  }
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(merged)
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
  try {
    const signal = AbortSignal.timeout(WEB_SOURCE_TIMEOUT_MS)
    let target = parseHttpUrl(url)
    for (let hop = 0; ; hop += 1) {
      const response = await fetchHop(target, signal)
      if (isRedirectStatus(response.status)) {
        const location = response.headers.get('location')
        cancelResponseBody(response)
        if (location === null || hop >= WEB_SOURCE_MAX_REDIRECTS) {
          throw new Error(WEB_SOURCE_FETCH_FAILED)
        }
        target = parseHttpUrl(new URL(location, target).href)
        continue
      }
      return await finalizeResponse(response, target, signal)
    }
  } catch (error_) {
    rethrowStableOrWrap(error_, WEB_SOURCE_FETCH_FAILED)
  }
}

export {
  fetchWebSource,
  setWebSourceNetworkForTests,
  WEB_SOURCE_FETCH_FAILED,
  WEB_SOURCE_NON_TEXT,
  WEB_SOURCE_SIGN_IN_REQUIRED,
}
export type { FetchedWebSource, ResolvedAddress, WebSourceNetworkOverrides }
