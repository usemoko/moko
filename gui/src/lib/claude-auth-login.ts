import { openUrl } from '@tauri-apps/plugin-opener'

import { writeClaudeCredential } from './claude-auth-keychain'
import { request } from './claude-auth-sidecar'
import { agentUrl, isClaudeCredential, setClaudeAuthState } from './claude-auth-state'
import type { ClaudeCredential } from './claude-auth-state'
import { readSse } from './sse'
import type { SseEvent } from './sse'

/**
 * Claude OAuth login (spec #18): the sidecar runs pi's stock Anthropic flow
 * and streams progress over SSE; this module consumes the stream, opens the
 * system browser from the `auth_url` event, surfaces the paste fallback, and
 * persists the terminal credential to the keychain.
 */

let loginAbort = undefined as AbortController | undefined

interface ClaudeLoginHandlers {
  onProgress?: (message: string) => void
  /** Called when the paste fallback is pending; show UI on demand. */
  onPastePrompt?: (prompt: { message: string; placeholder?: string }) => void
}

/** Aborts the in-flight login stream, if any (idempotent, synchronous). */
function abortPendingLogin(): void {
  loginAbort?.abort()
}

/** Terminal callbacks and UI handlers the login stream consumer drives. */
interface LoginSink {
  handlers: ClaudeLoginHandlers
  resolve: (credential: ClaudeCredential) => void
  reject: (error: Error) => void
}

/**
 * Starts Claude OAuth login: the sidecar runs pi's stock Anthropic flow and
 * streams progress. The system browser opens from the `auth_url` event.
 * Resolves with the credential on success (also written to the keychain);
 * rejects with an Error on failure or cancel.
 *
 * @param {ClaudeLoginHandlers} [handlers] - UI callbacks for progress and the
 *   paste fallback.
 * @returns {Promise<ClaudeCredential>} the logged-in credential.
 */
async function startClaudeLogin(handlers: ClaudeLoginHandlers = {}): Promise<ClaudeCredential> {
  abortPendingLogin()
  const abort = new AbortController()
  loginAbort = abort
  setClaudeAuthState({ status: 'logging-in' })

  const response = await openLoginStream(abort.signal)
  const { promise, resolve, reject } = Promise.withResolvers<ClaudeCredential>()
  void persistLoginResult(promise)
  await consumeLoginStream(response.body, { handlers, resolve, reject })
  return promise
}

async function openLoginStream(signal: AbortSignal): Promise<Response> {
  const response = await fetch(`${agentUrl}/auth/login`, { method: 'POST', signal })
  if (!response.ok) {
    const message = await failureMessage(response, `login failed: ${response.status}`)
    setClaudeAuthState({ status: 'error', error: message })
    throw new Error(message)
  }
  if (!response.body) {
    setClaudeAuthState({ status: 'error', error: 'login stream unavailable' })
    throw new Error('login stream unavailable')
  }
  return response
}

async function failureMessage(response: Response, fallback: string): Promise<string> {
  const body = (await response.json().catch(() => ({}))) as { error?: string } | undefined
  return body?.error ?? fallback
}

async function persistLoginResult(promise: Promise<ClaudeCredential>): Promise<void> {
  try {
    const credential = await promise
    await writeClaudeCredential(credential).catch(() => {})
    setClaudeAuthState({ status: 'logged-in' })
  } catch (error) {
    setClaudeAuthState({
      status: 'error',
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

async function consumeLoginStream(
  stream: ReadableStream<Uint8Array>,
  sink: LoginSink,
): Promise<void> {
  try {
    for await (const event of readSse(stream)) {
      // oxlint-disable-next-line no-await-in-loop -- login SSE events must be handled strictly in order
      await handleLoginEvent(event, sink)
    }
    sink.reject(new Error('login stream closed before completion'))
  } catch (error) {
    sink.reject(error instanceof Error ? error : new Error(String(error)))
  }
}

async function handleLoginEvent(event: SseEvent, sink: LoginSink): Promise<void> {
  if (event.event === 'auth_url') {
    await openBrowserFromEvent(event)
  } else if (event.event === 'progress') {
    reportProgress(event, sink.handlers)
  } else if (event.event === 'paste') {
    reportPastePrompt(event, sink.handlers)
  } else if (event.event === 'done') {
    resolveDoneCredential(event, sink)
  } else if (event.event === 'error') {
    rejectLoginError(event, sink.reject)
  }
}

async function openBrowserFromEvent(event: SseEvent): Promise<void> {
  const parsed: { url?: string } = JSON.parse(event.data)
  if (parsed.url) {
    // pi never opens a browser itself; the gui opens the system browser from
    // the forwarded auth_url event.
    await openUrl(parsed.url)
  }
}

function reportProgress(event: SseEvent, handlers: ClaudeLoginHandlers): void {
  const parsed: { message?: string } = JSON.parse(event.data)
  handlers.onProgress?.(parsed.message ?? '')
  setClaudeAuthState({ status: 'logging-in', progress: parsed.message })
}

function reportPastePrompt(event: SseEvent, handlers: ClaudeLoginHandlers): void {
  const parsed: { message?: string; placeholder?: string } = JSON.parse(event.data)
  const prompt = { message: parsed.message ?? '', placeholder: parsed.placeholder }
  handlers.onPastePrompt?.(prompt)
  setClaudeAuthState({ status: 'logging-in', pastePending: prompt })
}

function resolveDoneCredential(event: SseEvent, sink: LoginSink): void {
  const parsed: { credential?: unknown } = JSON.parse(event.data)
  if (isClaudeCredential(parsed.credential)) {
    sink.resolve(parsed.credential)
  } else {
    sink.reject(new Error('login completed without a credential'))
  }
}

function rejectLoginError(event: SseEvent, reject: (error: Error) => void): void {
  const parsed: { message?: string } = JSON.parse(event.data)
  reject(new Error(parsed.message ?? 'login failed'))
}

/**
 * Feeds pasted input (code or redirect URL) into the pending paste prompt.
 *
 * @param {string} input - the pasted authorization code or redirect URL.
 * @returns {Promise<void>}
 */
async function submitClaudePaste(input: string): Promise<void> {
  await request('/auth/login/paste', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ input }),
  })
}

/**
 * Cancels an in-flight login (best effort).
 *
 * @returns {Promise<void>}
 */
async function cancelClaudeLogin(): Promise<void> {
  abortPendingLogin()
  await request('/auth/login/cancel', { method: 'POST' }).catch(() => {})
}

export {
  abortPendingLogin,
  cancelClaudeLogin,
  startClaudeLogin,
  submitClaudePaste,
  type ClaudeLoginHandlers,
}
