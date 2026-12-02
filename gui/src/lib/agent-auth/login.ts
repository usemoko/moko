import { LoginEvent } from '@moko/agent-contract'
import { openUrl } from '@tauri-apps/plugin-opener'

import { agentClient, ensureOk, sidecarError } from '../agent-client'
import { readSse } from '../sse'
import type { SseEvent } from '../sse'
import { refreshAgentAuth } from './refresh'
import { getAgentAuthState, setAgentAuthState } from './state'
import type { ProviderAccount } from './state'

let loginAbort = undefined as AbortController | undefined

function abortPendingLogin(): void {
  loginAbort?.abort()
}

interface LoginSink {
  resolve: (account: ProviderAccount) => void
  reject: (error: Error) => void
}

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

async function handleLoginEvent(event: SseEvent, sink: LoginSink): Promise<void> {
  const decoded = LoginEvent.assert({ event: event.event, data: JSON.parse(event.data) })
  switch (decoded.event) {
    case 'auth_url':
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

type DeviceCodeData = Extract<LoginEvent, { event: 'device_code' }>['data']
type SelectPromptData = Extract<LoginEvent, { event: 'select' }>['data']
type PastePromptData = Extract<LoginEvent, { event: 'paste' }>['data']

async function showDeviceCode(data: DeviceCodeData): Promise<void> {
  setAgentAuthState({
    ...getAgentAuthState(),
    status: 'logging-in',
    deviceCodePending: { userCode: data.userCode, verificationUri: data.verificationUri },
  })
  await openUrl(data.verificationUri).catch(() => {})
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

async function submitAgentPaste(input: string): Promise<void> {
  await ensureOk(agentClient.auth.login.paste.$post({ json: { input } }))
}

async function submitAgentLoginSelect(option: string): Promise<void> {
  await ensureOk(agentClient.auth.login.select.$post({ json: { option } }))
}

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
