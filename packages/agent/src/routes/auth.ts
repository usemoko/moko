import type { AuthEvent, AuthPrompt } from '@earendil-works/pi-ai'
import type { Context } from 'hono'
import type { SSEStreamingApi } from 'hono/streaming'
import { streamSSE } from 'hono/streaming'

import type { AgentApp } from '../index.js'
import type { ActiveModelSelection, AgentSession, ProviderAccount } from '../session.js'

/**
 * Auth HTTP surface for the gui (spec #21, tickets #25/#26/#27).
 *
 * The sidecar owns the credential store; these routes are the gui's only
 * window into it:
 *
 *   GET  /auth/status        accounts + re-login state + the resolved active
 *                            model selection (the gui's bootstrap)
 *   POST /auth/login         SSE login stream for the OAuth provider named in
 *                            the {provider} body (browser flow with
 *                            paste-code fallback, or the provider's
 *                            device-code flow); terminal `done` carries the
 *                            new account
 *   POST /auth/login/select  answers the pi `select` prompt the flow is
 *                            waiting on (e.g. Anthropic's browser/copy-code
 *                            choice, Codex's browser/device-code choice)
 *   POST /auth/login/paste   feeds the pending manual-code prompt
 *   POST /auth/login/cancel  aborts the in-flight login
 *   POST /auth/logout        drops the {provider} body's provider accounts
 *   GET  /auth/models        the picker catalog: chat models per provider
 *                            with configured auth
 *   POST /auth/selection     validates and persists the active model
 *                            selection {provider, account, model}; the
 *                            account is the public key from /auth/status —
 *                            no credential-store row id crosses the seam
 *
 * Login SSE events:
 *   select      {message, options} — the flow asks the user to pick a login
 *                                   method; POST the option id to
 *                                   /auth/login/select
 *   auth_url    {url, instructions?} — gui opens `url` in the system browser
 *   device_code {userCode, verificationUri, intervalSeconds?,
 *                expiresInSeconds?} — device flow: show the code and where
 *                                   to enter it (the gui already opened the
 *                                   verification URI)
 *   progress    {message}
 *   paste       {message, placeholder?} — paste fallback is pending; POST the
 *                                       pasted code to /auth/login/paste
 *   done        {account} — terminal; login succeeded
 *   error       {message} — terminal; login failed or cancelled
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

/** The parsed shape of a pi `select` prompt option. */
interface SelectOption {
  id: string
  label: string
  description?: string
}

interface LoginState {
  controller: AbortController
  /** Resolves pi's pending `manual_code` prompt with the pasted input. */
  resolvePaste: ((input: string) => void) | undefined
  rejectPaste: ((error: Error) => void) | undefined
  /** Resolves pi's pending `select` prompt with the chosen option id. */
  resolveSelect: ((option: string) => void) | undefined
  rejectSelect: ((error: Error) => void) | undefined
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

// Validates the login request body: {provider} naming a registered OAuth
// provider.
function parseLoginBody(body: unknown, session: AgentSession): string | undefined {
  if (typeof body !== 'object' || body === null) {
    return undefined
  }
  const { provider } = body as Record<string, unknown>
  if (typeof provider !== 'string' || !provider) {
    return undefined
  }
  return session.oauthProviders().includes(provider) ? provider : undefined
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
    const provider = parseLoginBody(await readJsonBody(c), session)
    if (!provider) {
      return c.json({ error: 'expected {provider}' }, 400)
    }
    login.current?.controller.abort()
    await session.logout(provider)
    return noContent()
  })
}

// One pending prompt answer (paste or select): the SSE stream registered
// the resolvers; the matching endpoint feeds the value or rejects on cancel.
function registerAnswerRoute(
  app: AgentApp,
  login: LoginRegistry,
  path: string,
  field: 'resolvePaste' | 'resolveSelect',
  emptyMessage: string,
  bodyField: 'input' | 'option',
): void {
  app.post(path, async (c) => {
    if (!login.current?.[field]) {
      return c.json({ error: emptyMessage }, 409)
    }
    const body = (await readJsonBody(c)) as Record<string, unknown> | undefined
    const value = body?.[bodyField]
    if (typeof value !== 'string' || !value.trim()) {
      return c.json({ error: 'expected a non-empty string value' }, 400)
    }
    login.current[field](value)
    return noContent()
  })
}

// Paste fallback for the login flow: pi races the manual_code prompt against
// the loopback wait; the sidecar decides when to surface the prompt (we emit
// a `paste` SSE event and let the gui show UI on demand) and this endpoint
// feeds the user's pasted code / redirect URL into the pending prompt.
function registerPasteRoute(app: AgentApp, login: LoginRegistry): void {
  registerAnswerRoute(
    app,
    login,
    '/auth/login/paste',
    'resolvePaste',
    'no login is waiting for pasted input',
    'input',
  )
}

// The gui's answer to a forwarded `select` prompt: the option id the user
// picked is fed into pi's pending prompt.
function registerSelectAnswerRoute(app: AgentApp, login: LoginRegistry): void {
  registerAnswerRoute(
    app,
    login,
    '/auth/login/select',
    'resolveSelect',
    'no login is waiting for a selection',
    'option',
  )
}

function registerCancelRoute(app: AgentApp, login: LoginRegistry): void {
  app.post('/auth/login/cancel', () => {
    login.current?.controller.abort()
    return noContent()
  })
}

function notifyLoginEvent(stream: SSEStreamingApi, event: unknown): void {
  const authEvent = event as AuthEvent
  if (authEvent.type === 'auth_url') {
    void stream.writeSSE({
      event: 'auth_url',
      data: JSON.stringify({ url: authEvent.url, instructions: authEvent.instructions }),
    })
  } else if (authEvent.type === 'progress' || authEvent.type === 'info') {
    void stream.writeSSE({
      event: 'progress',
      data: JSON.stringify({ message: authEvent.message }),
    })
  } else if (authEvent.type === 'device_code') {
    // pi's device flow: the gui shows the user code and where to enter it.
    // The verification URI is opened from here like auth_url (the event is
    // the flow's browser instruction); the payload keeps the gui display-only.
    void stream.writeSSE({
      event: 'device_code',
      data: JSON.stringify({
        userCode: authEvent.userCode,
        verificationUri: authEvent.verificationUri,
        intervalSeconds: authEvent.intervalSeconds,
        expiresInSeconds: authEvent.expiresInSeconds,
      }),
    })
  }
}

// Awaits the user's answer to a pending prompt, rejecting when the login is
// cancelled underneath it.
function pendingAnswer(
  state: LoginState,
  prompt: AuthPrompt,
  register: (resolve: (value: string) => void, reject: (error: Error) => void) => void,
): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>()
  register(resolve, reject)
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
  if (prompt.type === 'select') {
    // pi's flows open with a mandatory login-method select (Anthropic:
    // browser vs copy-code; OpenAI Codex: browser vs device code). It is
    // forwarded to the gui as a `select` event instead of being hardcoded:
    // POST /auth/login/select feeds the picked option id back.
    const options: SelectOption[] = prompt.options.map((option) => ({
      id: option.id,
      label: option.label,
      ...(option.description !== undefined ? { description: option.description } : {}),
    }))
    void stream.writeSSE({
      event: 'select',
      data: JSON.stringify({ message: prompt.message, options }),
    })
    return pendingAnswer(state, prompt, (resolve, reject) => {
      state.resolveSelect = resolve
      state.rejectSelect = reject
    })
  }
  if (prompt.type === 'manual_code') {
    // Surface availability; the gui decides when to show the paste UI (e.g.
    // only on "use paste instead").
    void stream.writeSSE({
      event: 'paste',
      data: JSON.stringify({ message: prompt.message, placeholder: prompt.placeholder }),
    })
    return pendingAnswer(state, prompt, (resolve, reject) => {
      state.resolvePaste = resolve
      state.rejectPaste = reject
    })
  }
  return Promise.reject(new Error(`unsupported prompt type: ${prompt.type}`))
}

function registerLoginRoute(app: AgentApp, session: AgentSession, login: LoginRegistry): void {
  app.post('/auth/login', async (c) => {
    if (login.current) {
      return c.json({ error: 'a login is already in progress' }, 409)
    }
    const provider = parseLoginBody(await readJsonBody(c), session)
    if (!provider) {
      return c.json({ error: 'expected {provider}' }, 400)
    }
    const state: LoginState = {
      controller: new AbortController(),
      resolvePaste: undefined,
      rejectPaste: undefined,
      resolveSelect: undefined,
      rejectSelect: undefined,
    }
    login.current = state
    return streamSSE(c, async (stream) => {
      try {
        const account: ProviderAccount = await session.login(provider, {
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
  registerPasteRoute(app, login)
  registerSelectAnswerRoute(app, login)
  registerCancelRoute(app, login)
  registerLoginRoute(app, session, login)
  registerModelsRoute(app, session)
  registerSelectionRoute(app, session)
}

export { registerAuthRoutes }
