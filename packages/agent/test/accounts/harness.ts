/**
 * Shared harness for the multi-account / API-key seam suites (spec #21,
 * ticket #29): the real Hono app in-process over a temp-file credential
 * store, pi's real login flows with claude.ai mocked at globalThis.fetch,
 * and behavior asserted only through the sidecar's HTTP surface.
 */

import { createHash } from 'node:crypto'

import { expect, vi } from 'vite-plus/test'

import type { AgentApp } from '../../src/index'
import { assistantReply, sseResponse } from '../chat/helpers'
import {
  bootstrapResponse,
  completePasteLogin,
  createTempCredentialStore,
  postJson,
  tokenResponse,
} from '../helpers'
import type { TempCredentialStore } from '../helpers'
import { expectDoneAccount, expectEvent, expectProgress, expectSseOk, readSse } from '../sse'
import type { SseEvent } from '../sse'

const TOKEN_URL = 'https://platform.claude.com/v1/oauth/token'
const BOOTSTRAP_URL = 'https://api.anthropic.com/api/claude_cli/bootstrap'
const MESSAGES_URL = 'https://api.anthropic.com/v1/messages'

const CHAT_MODEL = 'claude-fable-5'

let temp = undefined as TempCredentialStore | undefined

// Cleans up the temp store; register with afterEach in each suite.
async function cleanupAccountsTempStore(): Promise<void> {
  vi.unstubAllGlobals()
  await temp?.cleanup()
  temp = undefined
}

async function freshTempStore(): Promise<void> {
  temp = await createTempCredentialStore({ suffix: 'moko-accounts-' })
}

function rawUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input
  }
  return input instanceof URL ? input.href : input.url
}

function requestUrl(input: RequestInfo | URL): string {
  // The Anthropic SDK appends beta query flags; match on the path only.
  return rawUrl(input).split('?')[0]
}

/** Live controls for the mocked claude.ai / Anthropic endpoints. */
interface LoginIdentity {
  /** The identity (email) the next token exchange + bootstrap report. */
  email: string
  /** Set to rotate the tokens reported for `email`. */
  rotated: boolean
}

/** Everything the mock observed, live. */
interface ApiCalls {
  /** Recorded messages endpoint Authorization headers. */
  readonly authorizations: string[]
  /** Recorded chat request bodies. */
  readonly chatBodies: Record<string, unknown>[]
}

function accessToken(identity: LoginIdentity): string {
  const rotation = identity.rotated ? '-rotated-access' : '-live-access'
  return `sk-ant-oat-${identity.email}${rotation}`
}

/**
 * Mocks globalThis.fetch so the Anthropic token, bootstrap-identity, and
 * messages endpoints are handled locally; every other URL fails the test.
 * Token/bootstrap answers follow `identity` (each login reports its own
 * account); messages replies succeed with a canned assistant reply.
 *
 * @param {LoginIdentity} identity - the live identity controls.
 * @returns {ApiCalls} the observed requests, live.
 */
function mockAccountApi(identity: LoginIdentity): ApiCalls {
  const calls: ApiCalls = { authorizations: [], chatBodies: [] }
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit): Response => {
      const url = requestUrl(input)
      if (url === TOKEN_URL) {
        // Realistic OAuth access tokens: pi's Anthropic client only sends
        // Bearer auth for tokens carrying the sk-ant-oat OAuth marker.
        return tokenResponse(accessToken(identity), `${identity.email}-refresh`)
      }
      if (url.startsWith(BOOTSTRAP_URL)) {
        return bootstrapResponse(identity.email)
      }
      if (url === MESSAGES_URL) {
        calls.authorizations.push(new Headers(init?.headers).get('authorization') ?? '')
        calls.chatBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
        return sseResponse(assistantReply('hello from moko'))
      }
      throw new Error(`unexpected fetch: ${url}`)
    }),
  )
  return calls
}

// Stubs fetch so any network access fails the test.
function stubFetchToFail(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => {
      throw new Error(`unexpected fetch: ${requestUrl(input)}`)
    }),
  )
}

// The account shape a login with the given email produces.
function anthropicAccount(email: string): Record<string, unknown> {
  return {
    provider: 'anthropic',
    type: 'oauth',
    key: `email:${email}|org:org-uuid-1`,
    email,
    orgName: 'Example Org',
  }
}

// Opens POST /auth/login with a JSON body and the parsed event stream.
async function startJsonLoginStream(
  app: AgentApp,
  body: unknown,
): Promise<{
  response: Response
  events: AsyncGenerator<SseEvent>
}> {
  const response = await app.request('http://127.0.0.1/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { response, events: readSse(response.body as ReadableStream<Uint8Array>) }
}

// Drives one mocked Anthropic paste login through to its done account.
async function loginAnthropic(
  app: AgentApp,
  expected: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const stream = await startJsonLoginStream(app, { provider: 'anthropic', type: 'oauth' })
  expectSseOk(stream.response)
  await completePasteLogin(app, stream.events, `code-${String(expected.email ?? '')}`)
  // pi reports the token exchange as progress between the paste and done
  // (same wire contract as auth.test.ts's loginToDone).
  await expectProgress(stream.events, 'Exchanging')
  return expectDoneAccount(stream.events, expected)
}

// The non-secret public fingerprint the sidecar derives from an API key.
function keyFingerprint(key: string): string {
  return `key:${createHash('sha256').update(key).digest('hex').slice(0, 16)}`
}

// Drives one API-key login through the paste prompt to its done account.
async function loginApiKey(
  app: AgentApp,
  provider: string,
  key: string,
): Promise<Record<string, unknown>> {
  const stream = await startJsonLoginStream(app, { provider, type: 'api_key' })
  expectSseOk(stream.response)
  const paste = await expectEvent(stream.events, 'paste')
  const { message } = JSON.parse(paste.data) as { message: string }
  expect(message.toLowerCase()).toContain('api key')
  const response = await postJson(app, '/auth/login/paste', { input: key })
  expect(response.status).toBe(204)
  return expectDoneAccount(stream.events, {
    provider,
    type: 'api_key',
    key: keyFingerprint(key),
  })
}

export {
  CHAT_MODEL,
  cleanupAccountsTempStore,
  freshTempStore,
  keyFingerprint,
  loginAnthropic,
  loginApiKey,
  mockAccountApi,
  stubFetchToFail,
  anthropicAccount,
  type ApiCalls,
  type LoginIdentity,
}
