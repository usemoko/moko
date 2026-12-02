import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import type { AuthCredentialStore } from '@moko/agent-auth'
import { expect, vi } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import { expectEvent } from './sse'
import type { SseEvent } from './sse'

const TOKEN_URL = 'https://platform.claude.com/v1/oauth/token'
const BOOTSTRAP_URL = 'https://api.anthropic.com/api/claude_cli/bootstrap'

const CREDENTIAL_STORE_PATH_ENV = 'MOKO_CREDENTIAL_STORE_PATH'

const LEARNING_STORE_PATH_ENV = 'MOKO_LEARNING_STORE_PATH'

export interface AnthropicEndpointCalls {
  readonly tokens: Record<string, unknown>[]
  readonly bootstraps: string[]
}

interface AnthropicEndpointOptions {
  token?: (body: Record<string, unknown>) => Response | Promise<Response>
  bootstrap?: (authorization: string) => Response | Promise<Response>
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input
  }
  return input instanceof URL ? input.href : input.url
}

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

interface TempCredentialStore {
  path: string
  /**
   * A file path in the temp dir for restart tests that inject an explicit
   * file-backed learning store. Ordinary tests use the `:memory:` env pin.
   */
  learningPath: string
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

function postJson(app: AgentApp, path: string, body: unknown): Promise<Response> {
  return app.request(`http://127.0.0.1${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const NO_SELECTION = JSON.parse('null') as null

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

async function answerLoginSelect(
  app: AgentApp,
  events: AsyncGenerator<SseEvent>,
  option: string,
): Promise<void> {
  await expectEvent(events, 'select')
  const response = await postJson(app, '/auth/login/select', { option })
  expect(response.status).toBe(204)
}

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
