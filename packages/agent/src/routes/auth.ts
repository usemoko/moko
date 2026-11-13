import type { AuthPrompt, Credential } from '@earendil-works/pi-ai'
import type { Context } from 'hono'
import type { SSEStreamingApi } from 'hono/streaming'
import { streamSSE } from 'hono/streaming'

import type { AgentApp } from '../index.js'
import type { AgentSession } from '../session.js'

/**
 * Auth HTTP surface for the gui (spec #18).
 *
 * ## Rotation forwarding (consumed by the gui keychain mirror)
 * pi exposes no rotation event; the session layer's store `modify` hook is the
 * only observation point. Rotations (and logins and injections and logout)
 * are forwarded on `GET /auth/rotations` as Server-Sent Events:
 *
 *   event: credential   data: {"type":"oauth","refresh":…,"access":…,"expires":…}
 *   event: deleted      data: {}
 *
 * The gui keeps one long-lived rotation stream open and mirrors every
 * `credential` event into the OS keychain under `claude-oauth` (JSON
 * stringified); `deleted` removes the entry. The login stream's terminal
 * `done` event carries the same credential, so a gui that only logs in and
 * never rotates can skip the rotation stream — but keeping it open is what
 * makes refresh-token rotation survive across restarts.
 */

const ANTHROPIC = 'anthropic'

/** Sentinel for "the request had no parseable JSON body". */
const NO_JSON_BODY = Symbol('no-json-body')

interface LoginState {
  controller: AbortController
  /** Resolves pi's pending `manual_code` prompt with the pasted input. */
  resolvePaste: ((input: string) => void) | undefined
  rejectPaste: ((error: Error) => void) | undefined
}

interface LoginRegistry {
  current: LoginState | undefined
}

function isOAuthCredential(value: unknown): value is Credential {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const candidate = value as Record<string, unknown>
  return (
    candidate.type === 'oauth' &&
    typeof candidate.refresh === 'string' &&
    typeof candidate.access === 'string' &&
    typeof candidate.expires === 'number'
  )
}

async function readJsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json()
  } catch {
    return NO_JSON_BODY
  }
}

// oxlint-disable-next-line unicorn/no-null -- a 204 response carries no body; Hono's c.body expects null
const noContent = (c: Context): Response => c.body(null, 204)

function loginFailureMessage(error: unknown, aborted: boolean): string {
  if (aborted) {
    return 'Login cancelled'
  }
  return error instanceof Error ? error.message : String(error)
}

function registerStatusRoute(app: AgentApp, session: AgentSession): void {
  app.get('/auth/status', async (c) => {
    const authenticated = await session.hasCredential()
    return c.json({ authenticated, provider: authenticated ? ANTHROPIC : undefined })
  })
}

function registerSessionRoute(app: AgentApp, session: AgentSession): void {
  app.post('/auth/session', async (c) => {
    const body = await readJsonBody(c)
    if (!isOAuthCredential(body)) {
      return c.json(
        { error: 'expected an OAuth credential {type:"oauth",refresh,access,expires}' },
        400,
      )
    }
    await session.injectCredential(body)
    return noContent(c)
  })
}

function registerLogoutRoute(app: AgentApp, session: AgentSession, login: LoginRegistry): void {
  app.post('/auth/logout', async (c) => {
    login.current?.controller.abort()
    await session.logout()
    return noContent(c)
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
    return noContent(c)
  })
}

function registerCancelRoute(app: AgentApp, login: LoginRegistry): void {
  app.post('/auth/login/cancel', (c) => {
    login.current?.controller.abort()
    return noContent(c)
  })
}

function notifyLoginEvent(stream: SSEStreamingApi, event: unknown): void {
  const authEvent = event as
    | { type: 'auth_url'; url: string; instructions?: string }
    | { type: 'progress'; message: string }
    | { type: 'info'; message: string }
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
  if (prompt.type === 'manual_code') {
    // Surface availability; the gui decides when to show the paste UI (e.g.
    // only on "use paste instead").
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

// SSE login stream. Events:
//   auth_url  {url, instructions?}  — gui opens `url` in the system browser
//   progress  {message}
//   paste     {message, placeholder?} — paste fallback is pending; POST the
//                                       pasted code to /auth/login/paste
//   done      {credential}            — terminal; login succeeded
//   error     {message}               — terminal; login failed or cancelled
function registerLoginRoute(app: AgentApp, session: AgentSession, login: LoginRegistry): void {
  app.post('/auth/login', (c) => {
    if (login.current) {
      return c.json({ error: 'a login is already in progress' }, 409)
    }
    const state: LoginState = {
      controller: new AbortController(),
      resolvePaste: undefined,
      rejectPaste: undefined,
    }
    login.current = state
    return streamSSE(c, async (stream) => {
      try {
        const credential = await session.login({
          signal: state.controller.signal,
          notify(event) {
            notifyLoginEvent(stream, event)
          },
          prompt(prompt) {
            return answerPrompt(stream, state, prompt)
          },
        })
        await stream.writeSSE({ event: 'done', data: JSON.stringify({ credential }) })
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

function forwardRotations(stream: SSEStreamingApi, session: AgentSession): () => void {
  return session.onCredentialWrite(async (credential) => {
    try {
      await writeRotationEvent(stream, credential)
    } catch {
      // client disconnected mid-write
    }
  })
}

async function writeRotationEvent(
  stream: SSEStreamingApi,
  credential: Credential | undefined,
): Promise<void> {
  const message = credential
    ? { event: 'credential', data: JSON.stringify(credential) }
    : { event: 'deleted', data: '{}' }
  await stream.writeSSE(message)
}

async function replayCurrentCredential(
  stream: SSEStreamingApi,
  session: AgentSession,
): Promise<void> {
  const initial = await session.currentCredential()
  if (!initial) {
    return
  }
  try {
    await stream.writeSSE({ event: 'credential', data: JSON.stringify(initial) })
  } catch {
    // client disconnected before the replay landed
  }
}

function streamRotations(c: Context, session: AgentSession): Response {
  // streamSSE closes the body when this callback returns, so keep it alive
  // until the client disconnects (reader cancel → stream.abort).
  const { promise: aborted, resolve: markAborted } = Promise.withResolvers<void>()
  return streamSSE(c, async (stream) => {
    const unsubscribe = forwardRotations(stream, session)
    stream.onAbort(() => {
      unsubscribe()
      markAborted()
    })

    // Replay the current credential (if any) on connect so late subscribers
    // converge immediately.
    await replayCurrentCredential(stream, session)

    await aborted
  })
}

// Long-lived rotation stream (see module doc comment). On connect, the
// current credential (if any) is replayed so late subscribers converge.
function registerRotationsRoute(app: AgentApp, session: AgentSession): void {
  app.get('/auth/rotations', (c) => streamRotations(c, session))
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
  registerSessionRoute(app, session)
  registerLogoutRoute(app, session, login)
  registerPasteRoute(app, login)
  registerCancelRoute(app, login)
  registerLoginRoute(app, session, login)
  registerRotationsRoute(app, session)
}

export { registerAuthRoutes }
