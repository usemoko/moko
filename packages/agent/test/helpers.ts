import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import type { AuthCredentialStore } from '@moko/agent-auth'
import { expect, vi } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import { expectEvent } from './sse'
import type { SseEvent } from './sse'

/**
 * Driving helpers for the agent auth tests: fetch mocks for the Anthropic
 * token + bootstrap endpoints, credential-store seeding through the
 * agent-auth package's public API, and small request/assertion helpers
 * shared by the login, persistence, logout, and refresh tests.
 */

const TOKEN_URL = 'https://platform.claude.com/v1/oauth/token'
const BOOTSTRAP_URL = 'https://api.anthropic.com/api/claude_cli/bootstrap'

/** Env var pinning the credential store to a temp file (never a real user DB). */
const CREDENTIAL_STORE_PATH_ENV = 'MOKO_CREDENTIAL_STORE_PATH'

/** Env var pinning the learning store to a temp file (never a real user DB). */
const LEARNING_STORE_PATH_ENV = 'MOKO_LEARNING_STORE_PATH'

/** Everything the mocked Anthropic endpoints observed, live. */
export interface AnthropicEndpointCalls {
  /** Recorded token endpoint request bodies. */
  readonly tokens: Record<string, unknown>[]
  /** Recorded bootstrap request authorization headers. */
  readonly bootstraps: string[]
}

interface AnthropicEndpointOptions {
  /** Produces the token endpoint response for each request body. */
  token?: (body: Record<string, unknown>) => Response | Promise<Response>
  /** Produces the bootstrap identity response for each request. */
  bootstrap?: (authorization: string) => Response | Promise<Response>
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input
  }
  return input instanceof URL ? input.href : input.url
}

/**
 * Handles the token endpoint: records the parsed request body, then answers
 * through the configured handler (the default fails the test).
 *
 * @param {AnthropicEndpointCalls} calls - the recorded-request sink.
 * @param {AnthropicEndpointOptions} options - per-endpoint response handlers.
 * @param {RequestInit} [init] - the observed fetch init.
 * @returns {Response | Promise<Response>} the endpoint response.
 */
function handleToken(
  calls: AnthropicEndpointCalls,
  options: AnthropicEndpointOptions,
  init?: RequestInit,
): Response | Promise<Response> {
  const body = JSON.parse(String(init?.body)) as Record<string, unknown>
  calls.tokens.push(body)
  if (!options.token) {
    throw new Error('unexpected fetch: token endpoint')
  }
  return options.token(body)
}

/**
 * Handles the bootstrap endpoint: records the request's authorization
 * header, then answers through the configured handler (the default fails
 * the test).
 *
 * @param {AnthropicEndpointCalls} calls - the recorded-request sink.
 * @param {AnthropicEndpointOptions} options - per-endpoint response handlers.
 * @param {RequestInit} [init] - the observed fetch init.
 * @returns {Response | Promise<Response>} the endpoint response.
 */
function handleBootstrap(
  calls: AnthropicEndpointCalls,
  options: AnthropicEndpointOptions,
  init?: RequestInit,
): Response | Promise<Response> {
  const authorization = new Headers(init?.headers).get('authorization') ?? ''
  calls.bootstraps.push(authorization)
  if (!options.bootstrap) {
    throw new Error('unexpected fetch: bootstrap endpoint')
  }
  return options.bootstrap(authorization)
}

/**
 * Mocks globalThis.fetch so Anthropic token and bootstrap requests are
 * handled locally; every other URL fails the test.
 *
 * @param {AnthropicEndpointOptions} [options] - per-endpoint response
 *   handlers (defaults fail the test).
 * @returns {AnthropicEndpointCalls} the observed requests, live.
 */
function mockAnthropicEndpoints(options: AnthropicEndpointOptions = {}): AnthropicEndpointCalls {
  const calls: AnthropicEndpointCalls = { tokens: [], bootstraps: [] }
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit): Response | Promise<Response> => {
      const url = requestUrl(input)
      if (url === TOKEN_URL) {
        return handleToken(calls, options, init)
      }
      if (url.startsWith(BOOTSTRAP_URL)) {
        return handleBootstrap(calls, options, init)
      }
      throw new Error(`unexpected fetch: ${url}`)
    }),
  )
  return calls
}

/**
 * A successful token endpoint response.
 *
 * @param {string} accessToken - the access token to return.
 * @param {string} refreshToken - the refresh token to return.
 * @returns {Response} the JSON token response.
 */
function tokenResponse(accessToken: string, refreshToken: string): Response {
  return Response.json(
    { access_token: accessToken, refresh_token: refreshToken, expires_in: 3600 },
    { status: 200 },
  )
}

/**
 * The recorded Anthropic bootstrap identity payload: the account/org slice
 * claude.ai reports for a Claude Pro/Max seat.
 *
 * @param {string} [email] - the account email to report.
 * @returns {Response} the JSON bootstrap response.
 */
function bootstrapResponse(email = 'ada@example.com'): Response {
  return Response.json({
    oauth_account: {
      account_uuid: 'account-uuid-1',
      account_email: email,
      organization_uuid: 'org-uuid-1',
      organization_name: 'Example Org',
    },
  })
}

/** Handle on a temp-file credential store pinned via the env override. */
interface TempCredentialStore {
  /** The pinned credential database path. */
  path: string
  /**
   * A file path in the temp dir for restart tests that inject an explicit
   * file-backed learning store. Ordinary tests use the `:memory:` env pin.
   */
  learningPath: string
  /** Closes the given stores, removes the temp dir, unsets both env overrides. */
  cleanup: (stores?: AuthCredentialStore[]) => Promise<void>
}

/**
 * Points the credential store at a fresh temp file and pins the learning
 * store to `:memory:` for ordinary HTTP tests (never a real user DB).
 * `learningPath` remains available for restart tests that inject a
 * file-backed LearningStore explicitly.
 *
 * @param {object} [options] - temp dir options.
 * @param {string} [options.suffix] - temp dir suffix for debugging.
 * @returns {Promise<TempCredentialStore>} the pinned paths and cleanup.
 */
async function createTempCredentialStore(options?: {
  suffix?: string
}): Promise<TempCredentialStore> {
  const dir = await mkdtemp(join(tmpdir(), options?.suffix ?? 'moko-agent-auth-'))
  const path = join(dir, 'agent-auth.db')
  const learningPath = join(dir, 'learning.db')
  process.env[CREDENTIAL_STORE_PATH_ENV] = path
  process.env[LEARNING_STORE_PATH_ENV] = ':memory:'
  return {
    path,
    learningPath,
    async cleanup(stores = []) {
      for (const store of stores) {
        store.close()
      }
      delete process.env[CREDENTIAL_STORE_PATH_ENV]
      delete process.env[LEARNING_STORE_PATH_ENV]
      await rm(dir, { recursive: true, force: true })
    },
  }
}

/**
 * POSTs a JSON body to a sidecar route.
 *
 * @param {AgentApp} app - the in-process app.
 * @param {string} path - the route path.
 * @param {unknown} body - the JSON body.
 * @returns {Promise<Response>} the route response.
 */
function postJson(app: AgentApp, path: string, body: unknown): Promise<Response> {
  return app.request(`http://127.0.0.1${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

/** The selection value `/auth/status` reports when none is persisted. */
const NO_SELECTION = JSON.parse('null') as null

/**
 * Asserts `/auth/status` reports exactly the expected accounts (matched
 * object-wise), no re-login state, and the expected active selection (null
 * when omitted).
 *
 * @param {AgentApp} app - the in-process app.
 * @param {Record<string, unknown>[]} accounts - the expected accounts.
 * @param {Record<string, unknown>} [selection] - the expected selection.
 * @returns {Promise<void>}
 */
async function expectAccounts(
  app: AgentApp,
  accounts: Record<string, unknown>[],
  selection?: Record<string, unknown>,
): Promise<void> {
  const status = await app.request('http://127.0.0.1/auth/status')
  expect(await status.json()).toEqual({
    accounts,
    reLogin: [],
    selection: selection ?? NO_SELECTION,
  })
}

/**
 * Answers the forwarded `select` prompt (the flow's login-method choice)
 * with the given option id.
 *
 * @param {AgentApp} app - the in-process app.
 * @param {AsyncGenerator<SseEvent>} events - the login stream to read from.
 * @param {string} option - the option id to pick (e.g. 'browser').
 * @returns {Promise<void>}
 */
async function answerLoginSelect(
  app: AgentApp,
  events: AsyncGenerator<SseEvent>,
  option: string,
): Promise<void> {
  await expectEvent(events, 'select')
  const response = await postJson(app, '/auth/login/select', { option })
  expect(response.status).toBe(204)
}

/**
 * Drives the browser + paste half of the login flow: consumes the `select`
 * event (answering 'browser'), consumes the `auth_url` event (asserting it
 * carries the claude.ai authorize URL), consumes the `paste` event, then
 * posts the pasted input.
 *
 * @param {AgentApp} app - the in-process app.
 * @param {AsyncGenerator<SseEvent>} events - the login stream to read from.
 * @param {string} input - the pasted code or redirect URL.
 * @returns {Promise<void>}
 */
async function completePasteLogin(
  app: AgentApp,
  events: AsyncGenerator<SseEvent>,
  input: string,
): Promise<void> {
  await answerLoginSelect(app, events, 'browser')
  const authUrl = await expectEvent(events, 'auth_url')
  const { url } = JSON.parse(authUrl.data) as { url: string }
  expect(url).toContain('https://claude.ai/oauth/authorize')
  expect(url).toContain('redirect_uri=')
  await expectEvent(events, 'paste')
  const response = await postJson(app, '/auth/login/paste', { input })
  expect(response.status).toBe(204)
}

/** Locks older than this are from a killed test process and are reclaimed. */
const LOOPBACK_LOCK_STALE_MS = 60_000

/**
 * Holds a cross-process lock on a fixed OAuth loopback port. pi's openai
 * (Sign in with ChatGPT) and openai-codex browser flows both bind 1455, and
 * vitest runs test files in parallel workers, so files driving either flow
 * take this lock for their whole run.
 *
 * @param port - The loopback callback port the flow binds.
 * @returns Releases the lock.
 */
async function holdLoopbackPort(port: number): Promise<() => Promise<void>> {
  const lock = join(tmpdir(), `moko-test-loopback-${port}.lock`)
  for (;;) {
    try {
      await mkdir(lock)
      return () => rm(lock, { recursive: true, force: true })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw error
      }
      const held = await stat(lock).catch(() => undefined)
      if (held && Date.now() - held.mtimeMs > LOOPBACK_LOCK_STALE_MS) {
        await rm(lock, { recursive: true, force: true })
      } else {
        await sleep(25)
      }
    }
  }
}

export {
  answerLoginSelect,
  bootstrapResponse,
  completePasteLogin,
  createTempCredentialStore,
  CREDENTIAL_STORE_PATH_ENV,
  expectAccounts,
  holdLoopbackPort,
  LEARNING_STORE_PATH_ENV,
  mockAnthropicEndpoints,
  postJson,
  tokenResponse,
  type TempCredentialStore,
}
