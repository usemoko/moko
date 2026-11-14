import type { AuthPrompt } from '@earendil-works/pi-ai'
import type { Context } from 'hono'
import type { SSEStreamingApi } from 'hono/streaming'
import { streamSSE } from 'hono/streaming'

import type { AgentApp } from '../../index.js'
import type { AgentSession, ProviderAccount, ProviderDescriptor } from '../../session.js'
import { NO_JSON_BODY, noContent, readJsonBody } from './shared.js'

interface LoginState {
  controller: AbortController
  /** Resolves pi's pending `manual_code` prompt with the pasted input. */
  resolvePaste: ((input: string) => void) | undefined
  rejectPaste: ((error: Error) => void) | undefined
}

interface LoginRegistry {
  current: LoginState | undefined
}

interface LoginRequest {
  provider: string
  authType: 'oauth' | 'api_key'
}

function loginFailureMessage(error: unknown, aborted: boolean): string {
  if (aborted) {
    return 'Login cancelled'
  }
  return error instanceof Error ? error.message : String(error)
}

function notifyLoginEvent(stream: SSEStreamingApi, event: unknown): void {
  const authEvent = event as
    | { type: 'auth_url'; url: string; instructions?: string }
    | {
        type: 'device_code'
        userCode: string
        verificationUri: string
        intervalSeconds?: number
        expiresInSeconds?: number
      }
    | { type: 'progress'; message: string }
    | { type: 'info'; message: string }
  if (authEvent.type === 'auth_url') {
    void stream.writeSSE({
      event: 'auth_url',
      data: JSON.stringify({ url: authEvent.url, instructions: authEvent.instructions }),
    })
  } else if (authEvent.type === 'device_code') {
    // RFC 8628 device flow (Kimi): the gui shows the user code and opens
    // the verification URI while the sidecar polls for completion.
    void stream.writeSSE({
      event: 'device_code',
      data: JSON.stringify({
        userCode: authEvent.userCode,
        verificationUri: authEvent.verificationUri,
        intervalSeconds: authEvent.intervalSeconds,
        expiresInSeconds: authEvent.expiresInSeconds,
      }),
    })
  } else if (authEvent.type === 'progress' || authEvent.type === 'info') {
    void stream.writeSSE({
      event: 'progress',
      data: JSON.stringify({ message: authEvent.message }),
    })
  }
}

// Surfaces availability; the gui decides when to show the input UI (e.g.
// only on "use paste instead"). The same wire carries the OAuth manual-code
// fallback and the API-key prompt — both are a single pasted string fed
// through POST /auth/login/paste.
function awaitPastedInput(
  stream: SSEStreamingApi,
  state: LoginState,
  prompt: Extract<AuthPrompt, { type: 'manual_code' | 'secret' | 'text' }>,
): Promise<string> {
  void stream.writeSSE({
    event: 'paste',
    data: JSON.stringify({ message: prompt.message, placeholder: prompt.placeholder }),
  })
  const { promise, resolve, reject } = Promise.withResolvers<string>()
  state.resolvePaste = resolve
  state.rejectPaste = reject
  prompt.signal?.addEventListener('abort', () => reject(new Error('Login cancelled')), {
    once: true,
  })
  return promise
}

function answerPrompt(
  stream: SSEStreamingApi,
  state: LoginState,
  prompt: AuthPrompt,
): Promise<string> {
  // Read the tag before narrowing: the variant checks below exhaust
  // AuthPrompt, so by the final line `prompt` has narrowed to never and its
  // properties are inaccessible. Capturing the tag up front lets the
  // rejection still name the offending type.
  const promptType = prompt.type
  if (prompt.type === 'select') {
    // pi's stock Anthropic flow opens with a mandatory select. We always run
    // the browser flow (loopback callback + paste fallback are built in);
    // headless copy-code is out of scope.
    return Promise.resolve('browser')
  }
  if (prompt.type === 'manual_code' || prompt.type === 'secret' || prompt.type === 'text') {
    return awaitPastedInput(stream, state, prompt)
  }
  return Promise.reject(new Error(`unsupported prompt type: ${promptType}`))
}

function parseAuthType(type: unknown): 'oauth' | 'api_key' | undefined {
  if (type === undefined) {
    return 'oauth'
  }
  return type === 'oauth' || type === 'api_key' ? type : undefined
}

function parseProviderName(provider: unknown): string | undefined {
  if (provider === undefined) {
    return 'anthropic'
  }
  return typeof provider === 'string' && provider ? provider : undefined
}

// Validates the login request body: an optional {provider, type} pair; an
// absent body keeps the day-one default (anthropic OAuth) so older guis
// keep working.
function parseLoginBody(body: unknown): LoginRequest | undefined {
  if (typeof body !== 'object' || body === null) {
    return body === NO_JSON_BODY ? { provider: 'anthropic', authType: 'oauth' } : undefined
  }
  const { provider, type } = body as Record<string, unknown>
  const authType = parseAuthType(type)
  if (!authType) {
    return undefined
  }
  const providerName = parseProviderName(provider)
  if (!providerName) {
    return undefined
  }
  return { provider: providerName, authType }
}

function findLoginError(
  providers: ProviderDescriptor[],
  request: LoginRequest,
): { message: string; status: 400 | 404 } | undefined {
  const provider = providers.find((candidate) => candidate.id === request.provider)
  if (!provider) {
    return { message: `unknown provider: ${request.provider}`, status: 404 }
  }
  if (!provider.authTypes.includes(request.authType)) {
    return {
      message: `${request.provider} does not support ${request.authType} login`,
      status: 400,
    }
  }
  return undefined
}

// Everything the login handler needs to decide before the SSE stream opens:
// an error Response to return, or the validated request to stream against.
async function prepareLogin(c: Context, session: AgentSession): Promise<Response | LoginRequest> {
  const parsed = parseLoginBody(await readJsonBody(c))
  if (!parsed) {
    return c.json({ error: 'expected {provider?, type?: "oauth" | "api_key"}' }, 400)
  }
  const providers = await session.listProviders()
  const failure = findLoginError(providers, parsed)
  if (failure) {
    return c.json({ error: failure.message }, failure.status)
  }
  return parsed
}

interface LoginStreamContext {
  stream: SSEStreamingApi
  session: AgentSession
  login: LoginRegistry
  state: LoginState
  request: LoginRequest
}

async function runLoginStream(context: LoginStreamContext): Promise<void> {
  const { stream, session, login, state, request } = context
  try {
    const account: ProviderAccount = await session.login({
      provider: request.provider,
      authType: request.authType,
      interaction: {
        signal: state.controller.signal,
        notify(event) {
          notifyLoginEvent(stream, event)
        },
        prompt(prompt) {
          return answerPrompt(stream, state, prompt)
        },
      },
    })
    await stream.writeSSE({ event: 'done', data: JSON.stringify({ account }) })
  } catch (error) {
    const message = loginFailureMessage(error, state.controller.signal.aborted)
    await stream.writeSSE({ event: 'error', data: JSON.stringify({ message }) })
  } finally {
    login.current = undefined
    stream.close()
  }
}

function registerLoginRoute(app: AgentApp, session: AgentSession, login: LoginRegistry): void {
  app.post('/auth/login', async (c) => {
    if (login.current) {
      return c.json({ error: 'a login is already in progress' }, 409)
    }
    const prepared = await prepareLogin(c, session)
    if (prepared instanceof Response) {
      return prepared
    }
    const state: LoginState = {
      controller: new AbortController(),
      resolvePaste: undefined,
      rejectPaste: undefined,
    }
    login.current = state
    return streamSSE(c, (stream) =>
      runLoginStream({ stream, session, login, state, request: prepared }),
    )
  })
}

// Paste fallback for the login flow: pi races the manual_code prompt against
// the loopback wait; the sidecar decides when to surface the prompt (we emit
// a `paste` SSE event and let the gui show UI on demand) and this endpoint
// feeds the user's pasted code / redirect URL into the pending prompt.
function registerPasteRoute(app: AgentApp, login: LoginRegistry): void {
  app.post('/auth/login/paste', async (c) => {
    if (!login.current?.resolvePaste) {
      return c.json({ error: 'no login is waiting for pasted input' }, 409)
    }
    const body = (await readJsonBody(c)) as { input?: unknown } | undefined
    if (typeof body?.input !== 'string' || !body.input.trim()) {
      return c.json({ error: 'expected {input: string}' }, 400)
    }
    login.current.resolvePaste(body.input)
    return noContent()
  })
}

function registerCancelRoute(app: AgentApp, login: LoginRegistry): void {
  app.post('/auth/login/cancel', () => {
    login.current?.controller.abort()
    return noContent()
  })
}

export type { LoginRegistry }
export { registerCancelRoute, registerLoginRoute, registerPasteRoute }
