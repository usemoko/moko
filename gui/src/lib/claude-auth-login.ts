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
 * persists the terminal credential to the keychain. Progress and errors are
 * published to the global Claude auth state.
 */

let loginAbort = undefined as AbortController | undefined

/** Aborts the in-flight login stream, if any (idempotent, synchronous). */
function abortPendingLogin(): void {
  loginAbort?.abort()
}

/** Terminal callbacks the login stream consumer drives. */
interface LoginSink {
  resolve: (credential: ClaudeCredential) => void
  reject: (error: Error) => void
}

/**
 * Starts Claude OAuth login: the sidecar runs pi's stock Anthropic flow and
 * streams progress. The system browser opens from the `auth_url` event.
 * Resolves with the credential on success (also written to the keychain);
 * rejects with an Error on failure or cancel; every rejection is converted
 * to the `error` auth state (e.g. when the sidecar is unreachable).
 *
 * @returns {Promise<ClaudeCredential>} the logged-in credential.
 */
function startClaudeLogin(): Promise<ClaudeCredential> {
  abortPendingLogin()
  const abort = new AbortController()
  loginAbort = abort
  setClaudeAuthState({ status: 'logging-in' })

  const { promise, resolve, reject } = Promise.withResolvers<ClaudeCredential>()
  void persistLoginResult(promise)
  void runLogin(abort, { resolve, reject })
  return promise
}

async function runLogin(abort: AbortController, sink: LoginSink): Promise<void> {
  try {
    const body = await openLoginStream(abort.signal)
    await consumeLoginStream(body, sink)
  } catch (error) {
    sink.reject(error instanceof Error ? error : new Error(String(error)))
  }
}

async function openLoginStream(signal: AbortSignal): Promise<ReadableStream<Uint8Array>> {
  const response = await fetch(`${agentUrl}/auth/login`, { method: 'POST', signal })
  if (!response.ok) {
    throw new Error(await failureMessage(response, `login failed: ${response.status}`))
  }
  if (!response.body) {
    throw new Error('login stream unavailable')
  }
  return response.body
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
    reportProgress(event)
  } else if (event.event === 'paste') {
    reportPastePrompt(event)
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

function reportProgress(event: SseEvent): void {
  const parsed: { message?: string } = JSON.parse(event.data)
  setClaudeAuthState({ status: 'logging-in', progress: parsed.message })
}

function reportPastePrompt(event: SseEvent): void {
  const parsed: { message?: string; placeholder?: string } = JSON.parse(event.data)
  setClaudeAuthState({
    status: 'logging-in',
    pastePending: { message: parsed.message ?? '', placeholder: parsed.placeholder },
  })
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

export { abortPendingLogin, cancelClaudeLogin, startClaudeLogin, submitClaudePaste }
