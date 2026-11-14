import type { Context } from 'hono'
import type { SSEStreamingApi } from 'hono/streaming'
import { streamSSE } from 'hono/streaming'

import type { AgentApp } from '../../index.js'
import type { AgentSession, ProviderAccount, ProviderDescriptor } from '../../session.js'
import type { LoginRegistry, LoginState } from './prompts.js'
import { answerPrompt, notifyLoginEvent } from './prompts.js'
import { NO_JSON_BODY, noContent, readJsonBody } from './shared.js'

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

function parseAuthType(type: unknown): 'oauth' | 'api_key' | undefined {
  if (type === undefined) {
    return 'oauth'
  }
  return type === 'oauth' || type === 'api_key' ? type : undefined
}

// The {provider, type} pair of a present login body. A body that IS present
// must name its provider explicitly; an empty {} object is a 400, not a
// request for the default.
function parseLoginFields(body: object): LoginRequest | undefined {
  const { provider, type } = body as Record<string, unknown>
  const authType = parseAuthType(type)
  if (!authType || typeof provider !== 'string' || !provider) {
    return undefined
  }
  return { provider, authType }
}

// Validates the login request body: an optional {provider, type} pair. The
// pair itself is optional — an absent body keeps the day-one default
// (anthropic OAuth) so older guis keep working.
function parseLoginBody(body: unknown): LoginRequest | undefined {
  if (body === NO_JSON_BODY || body === undefined || body === null) {
    return { provider: 'anthropic', authType: 'oauth' }
  }
  if (typeof body !== 'object') {
    return undefined
  }
  return parseLoginFields(body)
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
      resolveSelect: undefined,
      rejectSelect: undefined,
    }
    login.current = state
    return streamSSE(c, (stream) =>
      runLoginStream({ stream, session, login, state, request: prepared }),
    )
  })
}

interface AnswerRouteOptions {
  path: string
  field: 'resolvePaste' | 'resolveSelect'
  emptyMessage: string
  bodyField: 'input' | 'option'
}

// Reads the answer endpoint's {input|option: string} body; any missing or
// blank value fails the same 400 as a non-object body.
async function parseAnswerBody(
  c: Context,
  bodyField: 'input' | 'option',
): Promise<string | undefined> {
  const body = (await readJsonBody(c)) as Record<string, unknown> | typeof NO_JSON_BODY
  if (typeof body !== 'object' || body === null) {
    return undefined
  }
  const value = (body as Record<string, unknown>)[bodyField]
  return typeof value === 'string' && value.trim() ? value : undefined
}

// One pending prompt answer (paste or select): the SSE stream registered
// the resolvers; the matching endpoint feeds the value or rejects on cancel.
function registerAnswerRoute(
  app: AgentApp,
  login: LoginRegistry,
  options: AnswerRouteOptions,
): void {
  app.post(options.path, async (c) => {
    const resolver = login.current?.[options.field]
    if (!resolver) {
      return c.json({ error: options.emptyMessage }, 409)
    }
    const value = await parseAnswerBody(c, options.bodyField)
    if (value === undefined) {
      return c.json({ error: 'expected a non-empty string value' }, 400)
    }
    resolver(value)
    return noContent()
  })
}

// Paste fallback for the login flow: pi races the manual_code prompt against
// the loopback wait; the sidecar decides when to surface the prompt (we emit
// a `paste` SSE event and let the gui show UI on demand) and this endpoint
// feeds the user's pasted code / redirect URL / API key into the pending
// prompt. The same wire carries the OAuth manual-code fallback and the
// API-key prompt — both are a single pasted string.
function registerPasteRoute(app: AgentApp, login: LoginRegistry): void {
  registerAnswerRoute(app, login, {
    path: '/auth/login/paste',
    field: 'resolvePaste',
    emptyMessage: 'no login is waiting for pasted input',
    bodyField: 'input',
  })
}

// The gui's answer to a forwarded `select` prompt: the option id the user
// picked is fed into pi's pending prompt.
function registerSelectAnswerRoute(app: AgentApp, login: LoginRegistry): void {
  registerAnswerRoute(app, login, {
    path: '/auth/login/select',
    field: 'resolveSelect',
    emptyMessage: 'no login is waiting for a selection',
    bodyField: 'option',
  })
}

function registerCancelRoute(app: AgentApp, login: LoginRegistry): void {
  app.post('/auth/login/cancel', () => {
    login.current?.controller.abort()
    return noContent()
  })
}

export type { LoginRegistry } from './prompts.js'
export { registerCancelRoute, registerLoginRoute, registerPasteRoute, registerSelectAnswerRoute }
