import { LoginEvent } from '@moko/agent-contract'
import { openUrl } from '@tauri-apps/plugin-opener'

import { refreshAgentAuth } from './agent-auth-refresh'
import { getAgentAuthState, setAgentAuthState } from './agent-auth-state'
import type { ProviderAccount } from './agent-auth-state'
import { agentClient, ensureOk, sidecarError } from './agent-client'
import { readSse } from './sse'
import type { SseEvent } from './sse'

/**
 * Provider login (spec #21, tickets #25/#28/#29; typed against the shared
 * contract in #31): the sidecar runs pi's login for the provider's auth
 * type — OAuth (browser flow, Kimi's RFC 8628 device-code flow, or an
 * API-key secret prompt) — and streams progress over SSE; this module
 * consumes the stream through the typed `hc` client, opens the system
 * browser from the `auth_url` / `device_code` events, surfaces the
 * paste/key input and resolves with the new provider account. The
 * credential is accepted once, pasted inward at login; it is never returned
 * on any status surface and never read back into the gui — it stays in the
 * sidecar's credential store. Progress and errors are published to the
 * global agent auth state.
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
): Promise<ReadableStream> {
  const response = await agentClient.auth.login.$post(
    { json: { provider, type: authType } },
    { init: { signal } },
  )
  if (!response.ok) {
    throw await sidecarError(response)
  }
  if (response.body === null) {
    throw new Error('login stream unavailable')
  }
  return response.body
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

async function consumeLoginStream(stream: ReadableStream, sink: LoginSink): Promise<void> {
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

// Dispatches one login SSE frame; frames that fail contract validation
// reject the stream, like malformed JSON did before the typed client.
async function handleLoginEvent(event: SseEvent, sink: LoginSink): Promise<void> {
  const decoded = LoginEvent.assert({ event: event.event, data: JSON.parse(event.data) })
  switch (decoded.event) {
    case 'auth_url':
      // pi never opens a browser itself; the gui opens the system browser
      // from the forwarded auth_url event.
      await openUrl(decoded.data.url)
      break
    case 'device_code':
      await showDeviceCode(decoded.data)
      break
    case 'select':
      showSelectPrompt(decoded.data)
      break
    case 'progress':
      reportProgress(decoded.data.message)
      break
    case 'paste':
      reportPastePrompt(decoded.data)
      break
    case 'done':
      sink.resolve(decoded.data.account)
      break
    case 'error':
      sink.reject(new Error(decoded.data.message))
      break
    default: {
      const exhaustive: never = decoded
      sink.reject(new Error(`unknown login event: ${JSON.stringify(exhaustive)}`))
    }
  }
}

// RFC 8628 device flow (Kimi): surface the user code + verification URI and
// open the URI in the system browser (it pre-fills the code) while the
// sidecar polls. The user backs out with the Cancel button, not by closing
// the browser tab.
type DeviceCodeData = Extract<LoginEvent, { event: 'device_code' }>['data']
type SelectPromptData = Extract<LoginEvent, { event: 'select' }>['data']
type PastePromptData = Extract<LoginEvent, { event: 'paste' }>['data']

async function showDeviceCode(data: DeviceCodeData): Promise<void> {
  setAgentAuthState({
    ...getAgentAuthState(),
    status: 'logging-in',
    deviceCodePending: { userCode: data.userCode, verificationUri: data.verificationUri },
  })
  await openUrl(data.verificationUri).catch(() => {
    // Browser unavailable: the code + URI stay visible for manual entry.
  })
}

function showSelectPrompt(data: SelectPromptData): void {
  setAgentAuthState({
    ...getAgentAuthState(),
    status: 'logging-in',
    selectPrompt: { message: data.message, options: data.options },
  })
}

function reportProgress(message: string): void {
  setAgentAuthState({ ...getAgentAuthState(), status: 'logging-in', progress: message })
}

function reportPastePrompt(data: PastePromptData): void {
  setAgentAuthState({
    ...getAgentAuthState(),
    status: 'logging-in',
    pastePending: { message: data.message, placeholder: data.placeholder },
  })
}

/**
 * Feeds pasted input (code or redirect URL) into the pending paste prompt.
 *
 * @param {string} input - the pasted authorization code or redirect URL.
 * @returns {Promise<void>}
 */
async function submitAgentPaste(input: string): Promise<void> {
  await ensureOk(agentClient.auth.login.paste.$post({ json: { input } }))
}

/**
 * Answers the pending login-method select with the picked option id.
 *
 * @param {string} option - the option id (e.g. 'browser', 'device_code').
 * @returns {Promise<void>}
 */
async function submitAgentLoginSelect(option: string): Promise<void> {
  await ensureOk(agentClient.auth.login.select.$post({ json: { option } }))
}

/**
 * Cancels an in-flight login (best effort).
 *
 * @returns {Promise<void>}
 */
async function cancelAgentLogin(): Promise<void> {
  abortPendingLogin()
  await ensureOk(agentClient.auth.login.cancel.$post({ json: null })).catch(() => {})
}

export {
  abortPendingLogin,
  cancelAgentLogin,
  startAgentLogin,
  submitAgentLoginSelect,
  submitAgentPaste,
}
