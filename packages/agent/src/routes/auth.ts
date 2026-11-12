import type { Credential } from '@earendil-works/pi-ai'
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

interface LoginState {
  controller: AbortController
  /** Resolves pi's pending `manual_code` prompt with the pasted input. */
  resolvePaste: ((input: string) => void) | undefined
  rejectPaste: ((error: Error) => void) | undefined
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

/**
 * Register the auth routes on the app. One login may run at a time.
 *
 * @param {AgentApp} app - the Hono app.
 * @param {AgentSession} session - the credential session.
 * @returns {void}
 */
export function registerAuthRoutes(app: AgentApp, session: AgentSession): void {
  let loginState: LoginState | undefined

  app.get('/auth/status', async (c) => {
    const authenticated = await session.hasCredential()
    return c.json({ authenticated, provider: authenticated ? ANTHROPIC : undefined })
  })

  app.post('/auth/session', async (c) => {
    const body = await c.req.json().catch(() => undefined)
    if (!isOAuthCredential(body)) {
      return c.json(
        { error: 'expected an OAuth credential {type:"oauth",refresh,access,expires}' },
        400,
      )
    }
    await session.injectCredential(body)
    return c.body(null, 204)
  })

  app.post('/auth/logout', async (c) => {
    loginState?.controller.abort()
    await session.logout()
    return c.body(null, 204)
  })

  // Paste fallback for the login flow: pi races the manual_code prompt against
  // the loopback wait; the sidecar decides when to surface the prompt (we emit
  // a `paste` SSE event and let the gui show UI on demand) and this endpoint
  // feeds the user's pasted code / redirect URL into the pending prompt.
  app.post('/auth/login/paste', async (c) => {
    if (!loginState?.resolvePaste) {
      return c.json({ error: 'no login is waiting for pasted input' }, 409)
    }
    const body: { input?: unknown } | undefined = await c.req.json().catch(() => undefined)
    if (typeof body?.input !== 'string' || !body.input.trim()) {
      return c.json({ error: 'expected {input: string}' }, 400)
    }
    loginState.resolvePaste(body.input)
    return c.body(null, 204)
  })

  app.post('/auth/login/cancel', async (c) => {
    loginState?.controller.abort()
    return c.body(null, 204)
  })

  // SSE login stream. Events:
  //   auth_url  {url, instructions?}  — gui opens `url` in the system browser
  //   progress  {message}
  //   paste     {message, placeholder?} — paste fallback is pending; POST the
  //                                       pasted code to /auth/login/paste
  //   done      {credential}            — terminal; login succeeded
  //   error     {message}               — terminal; login failed or cancelled
  app.post('/auth/login', async (c) => {
    if (loginState) {
      return c.json({ error: 'a login is already in progress' }, 409)
    }
    const state: LoginState = {
      controller: new AbortController(),
      resolvePaste: undefined,
      rejectPaste: undefined,
    }
    loginState = state
    return streamSSE(c, async (stream) => {
      try {
        const credential = await session.login({
          signal: state.controller.signal,
          notify(event) {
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
          },
          prompt(prompt) {
            if (prompt.type === 'select') {
              // pi's stock Anthropic flow opens with a mandatory select. We
              // always run the browser flow (loopback callback + paste
              // fallback are built in); headless copy-code is out of scope.
              return Promise.resolve('browser')
            }
            if (prompt.type === 'manual_code') {
              // Surface availability; the gui decides when to show the paste
              // UI (e.g. only on "use paste instead").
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
          },
        })
        await stream.writeSSE({ event: 'done', data: JSON.stringify({ credential }) })
      } catch (error) {
        const message = state.controller.signal.aborted
          ? 'Login cancelled'
          : error instanceof Error
            ? error.message
            : String(error)
        await stream.writeSSE({ event: 'error', data: JSON.stringify({ message }) })
      } finally {
        loginState = undefined
        stream.close()
      }
    })
  })

  // Long-lived rotation stream (see module doc comment). On connect, the
  // current credential (if any) is replayed so late subscribers converge.
  app.get('/auth/rotations', (c) => {
    return streamSSE(c, async (stream) => {
      // streamSSE closes the body when this callback returns, so keep it
      // alive until the client disconnects (reader cancel → stream.abort).
      const { promise: aborted, resolve: markAborted } = Promise.withResolvers<void>()
      const unsubscribe = session.onCredentialWrite((credential) => {
        void (
          credential
            ? stream.writeSSE({ event: 'credential', data: JSON.stringify(credential) })
            : stream.writeSSE({ event: 'deleted', data: '{}' })
        ).catch(() => undefined)
      })
      stream.onAbort(() => {
        unsubscribe()
        markAborted()
      })

      // Replay the current credential (if any) on connect so late subscribers
      // converge immediately.
      const initial = await session.currentCredential()
      if (initial) {
        await stream
          .writeSSE({ event: 'credential', data: JSON.stringify(initial) })
          .catch(() => undefined)
      }

      await aborted
    })
  })
}
