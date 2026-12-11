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
  stream.onAbort(() => state.controller.abort())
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
    if (login.current === state) {
      login.current = undefined
    }
    stream.close()
  }
}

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
        if (login.current) {
          return c.json({ error: 'a login is already in progress' }, 409)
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
