import { openUrl } from '@tauri-apps/plugin-opener'

import { refreshAgentAuth } from './agent-auth-refresh'
import { request } from './agent-auth-sidecar'
import { agentUrl, getAgentAuthState, setAgentAuthState } from './agent-auth-state'
import type { ProviderAccount } from './agent-auth-state'
import { readSse } from './sse'
import type { SseEvent } from './sse'

/**
 * Provider login (spec #21, tickets #25/#28/#29): the sidecar runs pi's
 * login for the provider's auth type — OAuth (browser flow, Kimi's RFC 8628
 * device-code flow, or an API-key secret prompt) — and streams progress
 * over SSE; this module consumes the stream, opens the system browser from
 * the `auth_url` / `device_code` events, surfaces the paste/key input
 * and resolves with the new provider account. The credential is accepted
 * once, pasted inward at login; it is never returned on any status surface
 * and never read back into the gui — it stays in the sidecar's credential
 * store. Progress and errors are published to the global agent auth state.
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
    (value.type === 'oauth' || value.type === 'api_key') &&
    typeof value.provider === 'string' &&
    typeof value.key === 'string'
  )
}

/**
 * Starts a provider login: the sidecar runs the provider's flow for the
 * auth type ('oauth' or 'api_key') and streams progress. The system browser
 * opens from the `auth_url` event; pasted input (OAuth code/redirect URL or
 * the API key) goes through `submitAgentPaste`. Resolves with the new
 * provider account on success; rejects with an Error on failure or cancel;
 * every rejection is converted to the `error` auth state (e.g. when the
 * sidecar is unreachable).
 *
 * @param {string} provider - the provider id to log in to.
 * @param {'oauth' | 'api_key'} authType - the login kind to run.
 * @returns {Promise<ProviderAccount>} the logged-in account.
 */
function startAgentLogin(
  provider: string,
  authType: 'oauth' | 'api_key',
): Promise<ProviderAccount> {
  abortPendingLogin()
  const abort = new AbortController()
  loginAbort = abort
  setAgentAuthState({ ...getAgentAuthState(), status: 'logging-in', progress: undefined })

  const { promise, resolve, reject } = Promise.withResolvers<ProviderAccount>()
  void persistLoginResult(promise)
  void runLogin({ abort, provider, authType, sink: { resolve, reject } })
  return promise
}

/** Inputs driving the login stream lifecycle. */
interface RunLoginOptions {
  abort: AbortController
  provider: string
  authType: 'oauth' | 'api_key'
  sink: LoginSink
}

async function runLogin(options: RunLoginOptions): Promise<void> {
  try {
    const body = await openLoginStream(options.abort.signal, options.provider, options.authType)
    await consumeLoginStream(body, options.sink)
  } catch (error) {
    options.sink.reject(error instanceof Error ? error : new Error(String(error)))
  }
}

async function openLoginStream(
  signal: AbortSignal,
  provider: string,
  authType: 'oauth' | 'api_key',
): Promise<ReadableStream<Uint8Array>> {
  const response = await fetch(`${agentUrl}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider, type: authType }),
    signal,
  })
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
    await promise
    // Re-read the authoritative status: the full account list (a repeated
    // login may add or replace an account beside the existing ones), the
    // resolved active selection, and the picker catalog.
    await refreshAgentAuth()
  } catch (error) {
    setAgentAuthState({
      ...getAgentAuthState(),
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
  } else if (event.event === 'device_code') {
    await showDeviceCode(event)
  } else if (event.event === 'select') {
    showSelectPrompt(event)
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

// RFC 8628 device flow (Kimi): surface the user code + verification URI and
// open the URI in the system browser (it pre-fills the code) while the
// sidecar polls. The user backs out with the Cancel button, not by closing
// the browser tab.
async function showDeviceCode(event: SseEvent): Promise<void> {
  const parsed: { userCode?: string; verificationUri?: string } = JSON.parse(event.data)
  if (!parsed.userCode || !parsed.verificationUri) {
    return
  }
  setAgentAuthState({
    ...getAgentAuthState(),
    status: 'logging-in',
    deviceCodePending: { userCode: parsed.userCode, verificationUri: parsed.verificationUri },
  })
  await openUrl(parsed.verificationUri).catch(() => {
    // Browser unavailable: the code + URI stay visible for manual entry.
  })
}

function showSelectPrompt(event: SseEvent): void {
  const parsed: {
    message?: string
    options?: { id: string; label: string; description?: string }[]
  } = JSON.parse(event.data)
  setAgentAuthState({
    ...getAgentAuthState(),
    status: 'logging-in',
    selectPrompt: {
      message: parsed.message ?? '',
      options: parsed.options ?? [],
    },
  })
}

function reportProgress(event: SseEvent): void {
  const parsed: { message?: string } = JSON.parse(event.data)
  setAgentAuthState({ ...getAgentAuthState(), status: 'logging-in', progress: parsed.message })
}

function reportPastePrompt(event: SseEvent): void {
  const parsed: { message?: string; placeholder?: string } = JSON.parse(event.data)
  setAgentAuthState({
    ...getAgentAuthState(),
    status: 'logging-in',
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
 * Answers the pending login-method select with the picked option id.
 *
 * @param {string} option - the option id (e.g. 'browser', 'device_code').
 * @returns {Promise<void>}
 */
async function submitAgentLoginSelect(option: string): Promise<void> {
  await request('/auth/login/select', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ option }),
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

export {
  abortPendingLogin,
  cancelAgentLogin,
  startAgentLogin,
  submitAgentLoginSelect,
  submitAgentPaste,
}
