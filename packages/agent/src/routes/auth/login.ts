import { arktypeValidator } from '@hono/arktype-validator'
import {
  CancelBody,
  LoginBody,
  LoginDonePayload,
  LoginErrorPayload,
  PasteBody,
  SelectBody,
} from '@moko/agent-contract'
import type { Context, Next } from 'hono'
import type { SSEStreamingApi } from 'hono/streaming'
import { streamSSE } from 'hono/streaming'

import type { AgentSession, ProviderAccount, ProviderDescriptor } from '../../session.js'
import { checked, factory, failOnInvalid, noContent, normalizeJsonBody } from '../shared.js'
import type { LoginRegistry, LoginState } from './prompts.js'
import { answerPrompt, notifyLoginEvent } from './prompts.js'

interface LoginRequest {
  provider: string
  authType: 'oauth' | 'api_key'
}

// The default login request: an absent (or explicit `null`) body keeps the
// day-one default so older guis keep working (spec #21 ticket #25).
const DEFAULT_LOGIN: LoginRequest = { provider: 'anthropic', authType: 'oauth' }

function loginFailureMessage(error: unknown, aborted: boolean): string {
  if (aborted) {
    return 'Login cancelled'
  }
  return error instanceof Error ? error.message : String(error)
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
// `body` is the contract-validated request body, or null for the
// absent-body default.
async function prepareLogin(
  c: Context,
  session: AgentSession,
  body: typeof LoginBody.infer | null,
): Promise<Response | LoginRequest> {
  const request = body
    ? { provider: body.provider, authType: body.type ?? DEFAULT_LOGIN.authType }
    : DEFAULT_LOGIN
  const providers = await session.listProviders()
  const failure = findLoginError(providers, request)
  if (failure) {
    return c.json({ error: failure.message }, failure.status)
  }
  return request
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
    const payload = checked(LoginDonePayload, { account })
    await stream.writeSSE({ event: 'done', data: JSON.stringify(payload) })
  } catch (error) {
    const message = loginFailureMessage(error, state.controller.signal.aborted)
    const payload = checked(LoginErrorPayload, { message })
    await stream.writeSSE({ event: 'error', data: JSON.stringify(payload) })
  } finally {
    login.current = undefined
    stream.close()
  }
}

// Runs after the body validation so an invalid body still gets the uniform
// 400 even while a login is in progress; only a valid body on a busy login
// keeps failing with the stateful 409.
function loginBusyGuard(
  login: LoginRegistry,
): (c: Context, next: Next) => Promise<Response | undefined> {
  return async (c: Context, next: Next): Promise<Response | undefined> => {
    if (login.current) {
      return c.json({ error: 'a login is already in progress' }, 409)
    }
    await next()
    return undefined
  }
}

/**
 * Builds the login-lifecycle route handlers (the SSE stream plus its
 * paste/select answer endpoints and cancel) with their dependencies
 * injected. The handlers share the one-login-at-a-time registry.
 *
 * The login route validates `LoginBody | null`: an absent (or `null`) body
 * is the day-one default; a present body must name a provider — `{}` is a
 * 400, as is unparseable JSON (the shared normalizer's {error} 400, raised
 * before the schema runs and before the busy guard). The answer endpoints
 * validate first, so a malformed answer is a 400 even when no flow is
 * waiting; a valid answer with no pending flow keeps its 409.
 *
 * @param {AgentSession} session - the credential session.
 * @param {LoginRegistry} login - the shared login registry.
 * @returns the login-lifecycle route handler tuples.
 */
function createLoginHandlers(session: AgentSession, login: LoginRegistry) {
  return {
    login: factory.createHandlers(
      normalizeJsonBody,
      arktypeValidator('json', LoginBody.or('null'), failOnInvalid),
      loginBusyGuard(login),
      async (c) => {
        const prepared = await prepareLogin(c, session, c.req.valid('json'))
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
      },
    ),
    // Paste fallback for the login flow (OAuth manual code / redirect URL /
    // API key — all a single pasted string) and the gui's answer to a
    // forwarded `select` prompt.
    loginPaste: factory.createHandlers(
      normalizeJsonBody,
      arktypeValidator('json', PasteBody, failOnInvalid),
      async (c) => {
        const resolver = login.current?.resolvePaste
        if (!resolver) {
          return c.json({ error: 'no login is waiting for pasted input' }, 409)
        }
        resolver(c.req.valid('json').input)
        return noContent()
      },
    ),
    loginSelect: factory.createHandlers(
      normalizeJsonBody,
      arktypeValidator('json', SelectBody, failOnInvalid),
      async (c) => {
        const resolver = login.current?.resolveSelect
        if (!resolver) {
          return c.json({ error: 'no login is waiting for a selection' }, 409)
        }
        resolver(c.req.valid('json').option)
        return noContent()
      },
    ),
    loginCancel: factory.createHandlers(
      normalizeJsonBody,
      arktypeValidator('json', CancelBody, failOnInvalid),
      async () => {
        login.current?.controller.abort()
        return noContent()
      },
    ),
  }
}

export type { LoginRegistry } from './prompts.js'
export { createLoginHandlers }
