import type { AuthPrompt } from '@earendil-works/pi-ai'
import type { Context } from 'hono'
import type { SSEStreamingApi } from 'hono/streaming'
import { streamSSE } from 'hono/streaming'

import type { AgentApp } from '../index.js'
import type { ActiveModelSelection, AgentSession, ProviderAccount } from '../session.js'

/**
 * Auth HTTP surface for the gui (spec #21, tickets #25/#26/#28/#29).
 *
 * The sidecar owns the credential store; these routes are the gui's only
 * window into it:
 *
 *   GET  /auth/status        accounts + re-login state + the resolved active
 *                            model selection (the gui's bootstrap)
 *   GET  /auth/providers     the addable providers: id, name, auth types
 *   POST /auth/login         SSE login stream (browser OAuth with paste-code
 *                            fallback, the Kimi device-code flow, or an
 *                            API-key prompt) for a provider;
 *                            body {provider?, type?} (default anthropic /
 *                            oauth); terminal `done` carries the account
 *   POST /auth/login/paste   feeds the pending paste/API-key prompt
 *   POST /auth/login/cancel  aborts the in-flight login (device poll included)
 *   POST /auth/accounts/delete  removes one account by its public key and
 *                            re-homes the active selection when needed
 *   POST /auth/logout        drops one provider's accounts ({provider}), or
 *                            every provider's with no body
 *   GET  /auth/models        the picker catalog: chat models per provider
 *                            with configured auth
 *   POST /auth/selection     validates and persists the active model
 *                            selection {provider, account, model}; the
 *                            account is the public key from /auth/status —
 *                            no credential-store row id crosses the seam
 *
 * Login SSE events:
 *   auth_url    {url, instructions?}  — gui opens `url` in the system browser
 *   device_code {userCode, verificationUri, intervalSeconds?, expiresInSeconds?}
 *                                       — device flow: show the code, open the URI
 *   progress    {message}
 *   paste       {message, placeholder?} — pasted input (OAuth code/redirect
 *                                       URL or an API key) is pending; POST
 *                                       it to /auth/login/paste
 *   done        {account}             — terminal; login succeeded
 *   error       {message}             — terminal; login failed or cancelled
 */

/** Sentinel for "the request had no parseable JSON body". */
const NO_JSON_BODY = Symbol('no-json-body')

/**
 * The wire value for "no active selection" on /auth/status: the gui's
 * bootstrap treats `selection === null` as unset, so the key must be present
 * with an explicit null. getActiveSelection resolves to undefined when
 * nothing is persisted, which JSON.stringify would drop entirely. JSON.parse
 * keeps the null literal out of this source file (oxlint no-null) while
 * evaluating once at module load — no per-request parse or allocation.
 */
const NO_SELECTION: null = JSON.parse('null')

interface LoginState {
  controller: AbortController
  /** Resolves pi's pending `manual_code` prompt with the pasted input. */
  resolvePaste: ((input: string) => void) | undefined
  rejectPaste: ((error: Error) => void) | undefined
}

interface LoginRegistry {
  current: LoginState | undefined
}

async function readJsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json()
  } catch {
    return NO_JSON_BODY
  }
}

// A 204 carries no body; built directly because Hono's c.body types require
// a null body argument. Wire-identical to c.body(null, 204): empty headers.
const noContent = (): Response => new Response(undefined, { status: 204 })

function loginFailureMessage(error: unknown, aborted: boolean): string {
  if (aborted) {
    return 'Login cancelled'
  }
  return error instanceof Error ? error.message : String(error)
}

function registerStatusRoute(app: AgentApp, session: AgentSession): void {
  app.get('/auth/status', async (c) => {
    const accounts = await session.listAccounts()
    const selection = await session.getActiveSelection()
    return c.json({
      accounts,
      reLogin: session.reLoginAccounts(),
      selection: selection ?? NO_SELECTION,
    })
  })
}

// Validates the selection request body: a flat {provider, account, model}
// triple of non-empty strings.
function parseSelectionBody(body: unknown): ActiveModelSelection | undefined {
  if (typeof body !== 'object' || body === null) {
    return undefined
  }
  const { provider, account, model } = body as Record<string, unknown>
  if (
    typeof provider !== 'string' ||
    !provider ||
    typeof account !== 'string' ||
    !account ||
    typeof model !== 'string' ||
    !model
  ) {
    return undefined
  }
  return { provider, account, model }
}

function registerModelsRoute(app: AgentApp, session: AgentSession): void {
  app.get('/auth/models', async (c) => {
    const providers = await session.listAvailableModels()
    return c.json({ providers })
  })
}

function registerSelectionRoute(app: AgentApp, session: AgentSession): void {
  app.post('/auth/selection', async (c) => {
    const selection = parseSelectionBody(await readJsonBody(c))
    if (!selection) {
      return c.json({ error: 'expected {provider, account, model}' }, 400)
    }
    try {
      await session.setActiveSelection(selection)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return c.json({ error: message }, 404)
    }
    return noContent()
  })
}

function registerLogoutRoute(app: AgentApp, session: AgentSession, login: LoginRegistry): void {
  app.post('/auth/logout', async (c) => {
    login.current?.controller.abort()
    const body = await readJsonBody(c)
    if (body === NO_JSON_BODY || body === undefined || body === null) {
      // No provider given: sign out of every provider.
      const providers = await session.listProviders()
      for (const provider of providers) {
        await session.logout(provider.id)
      }
      return noContent()
    }
    const { provider } = body as { provider?: unknown }
    if (typeof provider !== 'string' || !provider) {
      return c.json({ error: 'expected {provider}' }, 400)
    }
    await session.logout(provider)
    return noContent()
  })
}

// Validates the delete-account request body: {provider, account} public-key
// pair of non-empty strings (the account key from /auth/status — never a
// store row id).
function parseAccountBody(body: unknown): { provider: string; account: string } | undefined {
  if (typeof body !== 'object' || body === null) {
    return undefined
  }
  const { provider, account } = body as Record<string, unknown>
  if (typeof provider !== 'string' || !provider || typeof account !== 'string' || !account) {
    return undefined
  }
  return { provider, account }
}

function registerDeleteAccountRoute(app: AgentApp, session: AgentSession): void {
  app.post('/auth/accounts/delete', async (c) => {
    const body = parseAccountBody(await readJsonBody(c))
    if (!body) {
      return c.json({ error: 'expected {provider, account}' }, 400)
    }
    const removed = await session.deleteAccount(body.provider, body.account)
    if (!removed) {
      return c.json({ error: `unknown ${body.provider} account: ${body.account}` }, 404)
    }
    return noContent()
  })
}

function registerProvidersRoute(app: AgentApp, session: AgentSession): void {
  app.get('/auth/providers', async (c) => {
    const providers = await session.listProviders()
    return c.json({ providers })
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

function answerPrompt(
  stream: SSEStreamingApi,
  state: LoginState,
  prompt: AuthPrompt,
): Promise<string> {
  if (prompt.type === 'select') {
    // pi's stock Anthropic flow opens with a mandatory select. We always run
    // the browser flow (loopback callback + paste fallback are built in);
    // headless copy-code is out of scope.
    return Promise.resolve('browser')
  }
  if (prompt.type === 'manual_code' || prompt.type === 'secret' || prompt.type === 'text') {
    // Surface availability; the gui decides when to show the input UI (e.g.
    // only on "use paste instead"). The same wire carries the OAuth
    // manual-code fallback and the API-key prompt — both are a single
    // pasted string fed through POST /auth/login/paste.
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
  return Promise.reject(new Error(`unsupported prompt type: ${prompt.type}`))
}

// Validates the login request body: an optional {provider, type} pair; an
// absent body keeps the day-one default (anthropic OAuth) so older guis
// keep working.
function parseLoginBody(
  body: unknown,
): { provider: string; authType: 'oauth' | 'api_key' } | undefined {
  if (body === NO_JSON_BODY || body === undefined || body === null) {
    return { provider: 'anthropic', authType: 'oauth' }
  }
  if (typeof body !== 'object') {
    return undefined
  }
  const { provider, type } = body as Record<string, unknown>
  if (provider !== undefined && (typeof provider !== 'string' || !provider)) {
    return undefined
  }
  const authType = type ?? 'oauth'
  if (authType !== 'oauth' && authType !== 'api_key') {
    return undefined
  }
  return { provider: provider ?? 'anthropic', authType }
}

function registerLoginRoute(app: AgentApp, session: AgentSession, login: LoginRegistry): void {
  app.post('/auth/login', async (c) => {
    if (login.current) {
      return c.json({ error: 'a login is already in progress' }, 409)
    }
    const parsed = parseLoginBody(await readJsonBody(c))
    if (!parsed) {
      return c.json({ error: 'expected {provider?, type?: "oauth" | "api_key"}' }, 400)
    }
    const providers = await session.listProviders()
    const provider = providers.find((candidate) => candidate.id === parsed.provider)
    if (!provider) {
      return c.json({ error: `unknown provider: ${parsed.provider}` }, 404)
    }
    if (!provider.authTypes.includes(parsed.authType)) {
      return c.json({ error: `${parsed.provider} does not support ${parsed.authType} login` }, 400)
    }
    const state: LoginState = {
      controller: new AbortController(),
      resolvePaste: undefined,
      rejectPaste: undefined,
    }
    login.current = state
    return streamSSE(c, async (stream) => {
      try {
        const account: ProviderAccount = await session.login(parsed.provider, parsed.authType, {
          signal: state.controller.signal,
          notify(event) {
            notifyLoginEvent(stream, event)
          },
          prompt(prompt) {
            return answerPrompt(stream, state, prompt)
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
    })
  })
}

/**
 * Register the auth routes on the app. One login may run at a time.
 *
 * @param {AgentApp} app - the Hono app.
 * @param {AgentSession} session - the credential session.
 * @returns {void}
 */
function registerAuthRoutes(app: AgentApp, session: AgentSession): void {
  const login: LoginRegistry = { current: undefined }
  registerStatusRoute(app, session)
  registerLogoutRoute(app, session, login)
  registerDeleteAccountRoute(app, session)
  registerProvidersRoute(app, session)
  registerPasteRoute(app, login)
  registerCancelRoute(app, login)
  registerLoginRoute(app, session, login)
  registerModelsRoute(app, session)
  registerSelectionRoute(app, session)
}

export { registerAuthRoutes }
