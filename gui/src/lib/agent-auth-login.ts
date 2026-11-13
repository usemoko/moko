import { openUrl } from '@tauri-apps/plugin-opener'

import { refreshAgentAuth } from './agent-auth-refresh'
import { request } from './agent-auth-sidecar'
import { agentUrl, setAgentAuthState } from './agent-auth-state'
import type { ProviderAccount } from './agent-auth-state'
import { readSse } from './sse'
import type { SseEvent } from './sse'

/**
 * Provider OAuth login (spec #21, ticket #25): the sidecar runs pi's OAuth
 * flow and streams progress over SSE; this module consumes the stream, opens
 * the system browser from the `auth_url` event, surfaces the paste-code
 * fallback, and resolves with the new provider account. The credential never
 * reaches the gui — it stays in the sidecar's credential store. Progress and
 * errors are published to the global agent auth state.
 */

let loginAbort = undefined as AbortController | undefined

/** Aborts the in-flight login stream, if any (idempotent, synchronous). */
function abortPendingLogin(): void {
  loginAbort?.abort()
}

/** Terminal callbacks the login stream consumer drives. */
interface LoginSink {
  resolve: (account: ProviderAccount) => void
  reject: (error: Error) => void
}

function isProviderAccount(value: unknown): value is ProviderAccount {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('type' in value) ||
    !('provider' in value) ||
    !('key' in value)
  ) {
    return false
  }
  return (
    value.type === 'oauth' && typeof value.provider === 'string' && typeof value.key === 'string'
  )
}

/**
 * Starts OAuth login: the sidecar runs the provider's flow and streams
 * progress. The system browser opens from the `auth_url` event. Resolves
 * with the new provider account on success; rejects with an Error on failure
 * or cancel; every rejection is converted to the `error` auth state (e.g.
 * when the sidecar is unreachable).
 *
 * @returns {Promise<ProviderAccount>} the logged-in account.
 */
function startAgentLogin(): Promise<ProviderAccount> {
  abortPendingLogin()
  const abort = new AbortController()
  loginAbort = abort
  setAgentAuthState({ status: 'logging-in', accounts: [], reLogin: [] })

  const { promise, resolve, reject } = Promise.withResolvers<ProviderAccount>()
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

async function persistLoginResult(promise: Promise<ProviderAccount>): Promise<void> {
  try {
    const account = await promise
    setAgentAuthState({ status: 'logged-in', accounts: [account], reLogin: [], selection: null })
    // Re-read the authoritative status (the resolved active selection) and
    // the picker catalog now that the account set changed.
    await refreshAgentAuth()
  } catch (error) {
    setAgentAuthState({
      status: 'error',
      accounts: [],
      reLogin: [],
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
    resolveDoneAccount(event, sink)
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
  setAgentAuthState({ status: 'logging-in', accounts: [], reLogin: [], progress: parsed.message })
}

function reportPastePrompt(event: SseEvent): void {
  const parsed: { message?: string; placeholder?: string } = JSON.parse(event.data)
  setAgentAuthState({
    status: 'logging-in',
    accounts: [],
    reLogin: [],
    pastePending: { message: parsed.message ?? '', placeholder: parsed.placeholder },
  })
}

function resolveDoneAccount(event: SseEvent, sink: LoginSink): void {
  const parsed: { account?: unknown } = JSON.parse(event.data)
  if (isProviderAccount(parsed.account)) {
    sink.resolve(parsed.account)
  } else {
    sink.reject(new Error('login completed without an account'))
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
async function submitAgentPaste(input: string): Promise<void> {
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
async function cancelAgentLogin(): Promise<void> {
  abortPendingLogin()
  await request('/auth/login/cancel', { method: 'POST' }).catch(() => {})
}

export { abortPendingLogin, cancelAgentLogin, startAgentLogin, submitAgentPaste }
