/* oxlint-disable import/no-nodejs-modules -- test harness runs on local Node */
import { mkdtemp } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { createClient } from '@libsql/client'
import type { Client } from '@libsql/client'
import { migrateLocalDb } from '@moko/db'

import type { App } from '../src/server'
import { createApp } from '../src/server'
import type { ServerEnv, ServerServices } from '../src/services'
import { createServices } from '../src/services'

const require = createRequire(import.meta.url)
const dbPackageRoot = dirname(require.resolve('@moko/db/package.json'))
const migrationsFolder = join(dbPackageRoot, 'src', 'migrations')

const BASE_URL = 'http://localhost:3000'

const env: ServerEnv = {
  BETTER_AUTH_SECRET: 'test-secret-test-secret-test-secret-32!',
  BETTER_AUTH_URL: BASE_URL,
  CORS_ORIGIN: 'http://localhost:1420',
  GITHUB_CLIENT_ID: 'test-github-client-id',
  GITHUB_CLIENT_SECRET: 'test-github-client-secret',
  MOKO_DEEP_LINK_SCHEME: 'moko://auth/callback',
}

interface MockGitHubUser {
  /** GitHub /user payload. MUST include `id` — it is the account-link key. */
  profile: Record<string, unknown> & { id: number; login: string; email: string | null }
  /** GitHub /user/emails payload. */
  emails: { email: string; primary: boolean; verified: boolean }[]
}

/** Mutable mock state: each test installs the GitHub user it wants. */
const githubUser: MockGitHubUser = {
  profile: { id: 1, login: 'octocat', email: 'octocat@example.com' },
  emails: [{ email: 'octocat@example.com', primary: true, verified: true }],
}

const { fetch: realFetch } = globalThis

/** Per-test-run server plus its temp database. */
interface Harness {
  dir: string
  services: ServerServices
  app: App
  /** Raw client over the same SQLite file, for direct database effects. */
  rawDb: Client
}

/** Installs the GitHub user the mocked HTTP API will serve.
 * @param {MockGitHubUser} user - the /user and /user/emails payloads.
 */
function installGitHubUser(user: MockGitHubUser): void {
  githubUser.profile = user.profile
  githubUser.emails = user.emails
}

/** Restores the real fetch implementation after a test run. */
function restoreFetch(): void {
  globalThis.fetch = realFetch
}

/** Builds the in-process server against a real temp SQLite database.
 * @param {Harness} target - harness object to populate.
 */
async function setupHarness(target: Harness): Promise<void> {
  target.dir = await mkdtemp(join(tmpdir(), 'moko-server-test-'))
  target.services = createServices({
    ...env,
    MOKO_LOCAL_DB_URL: `file:${join(target.dir, 'test.db')}`,
  })
  await migrateLocalDb(target.services.db, { migrationsFolder })
  target.app = createApp(target.services)
  target.rawDb = createClient({ url: `file:${join(target.dir, 'test.db')}` })

  globalThis.fetch = ((input: RequestInfo | URL) => {
    const url = resolveUrl(input)
    if (url.startsWith('https://github.com/login/oauth/access_token')) {
      return Promise.resolve(
        Response.json({
          access_token: 'mock-github-access-token',
          token_type: 'bearer',
          scope: 'read:user,user:email',
        }),
      )
    }
    if (url === 'https://api.github.com/user') {
      return Promise.resolve(Response.json(githubUser.profile))
    }
    if (url === 'https://api.github.com/user/emails') {
      return Promise.resolve(Response.json(githubUser.emails))
    }
    return Promise.reject(
      new Error(`unexpected fetch during test (GitHub must be fully mocked): ${url}`),
    )
  }) as typeof fetch
}

function resolveUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input
  }
  if (input instanceof URL) {
    return input.href
  }
  return input.url
}

/** Base64url-encode raw digest bytes (no padding).
 * @param {ArrayBuffer} buffer - the digest bytes.
 * @returns {string} base64url-encoded string.
 */
function base64url(buffer: ArrayBuffer): string {
  let binary = ''
  for (const byte of new Uint8Array(buffer)) {
    binary += String.fromCodePoint(byte)
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '')
}

/** RFC 7636 S256 challenge, as the desktop app computes it.
 * @param {string} verifier - the PKCE verifier.
 * @returns {Promise<string>} the base64url-encoded challenge.
 */
async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return base64url(digest)
}

/** Generates a fresh PKCE verifier/challenge pair.
 * @returns {Promise<{ verifier: string; challenge: string }>} the pair.
 */
async function newChallenge(): Promise<{ verifier: string; challenge: string }> {
  const verifier = crypto.randomUUID()
  return { verifier, challenge: await pkceChallenge(verifier) }
}

/** Collect `name=value` pairs from a response's Set-Cookie headers.
 * @param {Response} response - the HTTP response.
 * @returns {Record<string, string>} cookie name/value pairs.
 */
function extractCookies(response: Response): Record<string, string> {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] }
  const setCookies =
    typeof headers.getSetCookie === 'function'
      ? headers.getSetCookie()
      : [response.headers.get('set-cookie')].filter((c): c is string => typeof c === 'string')
  const cookies: Record<string, string> = {}
  for (const header of setCookies) {
    const [pair] = header.split(';')
    const [name, ...rest] = (pair ?? '').trim().split('=')
    if (name) {
      cookies[name] = rest.join('=')
    }
  }
  return cookies
}

/** Renders cookies as a request Cookie header value.
 * @param {Record<string, string>} cookies - cookie name/value pairs.
 * @returns {string} the Cookie header value.
 */
function cookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ')
}

interface CallOptions {
  body?: unknown
  cookies?: Record<string, string>
  bearer?: string
}

interface AppRequest extends CallOptions {
  method: string
  path: string
}

/** Sends a request through the in-process app.
 * @param {App} app - the server under test.
 * @param {AppRequest} request - method, path, and optional body/cookies/bearer.
 * @returns {Promise<Response>} the HTTP response.
 */
function callApp(app: App, request: AppRequest): Promise<Response> {
  const { method, path, body, cookies, bearer } = request
  const headers = new Headers({ origin: BASE_URL })
  if (body !== undefined) {
    headers.set('content-type', 'application/json')
  }
  if (cookies) {
    headers.set('cookie', cookieHeader(cookies))
  }
  if (bearer) {
    headers.set('authorization', `Bearer ${bearer}`)
  }
  const httpRequest = new Request(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return Promise.resolve(app.fetch(httpRequest))
}

/** Normalizes an oRPC serializer-envelope body (`{ json: … }`) to the payload.
 * @param {Response} response - the oRPC HTTP response.
 * @returns {Promise<unknown>} the decoded payload.
 */
async function rpcPayload(response: Response): Promise<unknown> {
  const body: unknown = await response.json()
  if (body !== null && typeof body === 'object' && 'json' in body) {
    return body.json
  }
  return body
}

/** Ages a handoff code out directly in the database (the 60s TTL is
 * otherwise untestable at the HTTP boundary without waiting).
 * @param {Harness} harness - the test harness.
 * @param {string} code - the handoff code to expire.
 */
async function expireHandoffCode(harness: Harness, code: string): Promise<void> {
  await harness.rawDb.execute({
    sql: 'UPDATE handoff_code SET expires_at = ? WHERE code = ?',
    args: [Date.now() - 1000, code],
  })
}

export {
  BASE_URL,
  callApp,
  expireHandoffCode,
  extractCookies,
  installGitHubUser,
  newChallenge,
  restoreFetch,
  rpcPayload,
  setupHarness,
  type CallOptions,
  type Harness,
  type MockGitHubUser,
}
