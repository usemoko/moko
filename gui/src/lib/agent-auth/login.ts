import { LoginEvent } from '@moko/agent-contract'
import { openUrl } from '@tauri-apps/plugin-opener'

import { agentClient, ensureOk, sidecarError } from '../agent-client'
import { readSse } from '../sse'
import type { SseEvent } from '../sse'
import { refreshAgentAuth } from './refresh'
import type { AgentAuthState } from './state'
import { getAgentAuthState, setAgentAuthState } from './state'

const BROWSER_METHOD = 'browser'

let loginAbort: AbortController | undefined

function abortPendingLogin(): void {
  const abort = loginAbort
  if (abort === undefined) return
  loginAbort = undefined
  abort.abort()
  setAgentAuthState({ ...getAgentAuthState(), login: undefined })
}

async function startAgentLogin(provider: string, authType: 'oauth' | 'api_key'): Promise<void> {
  if (loginAbort !== undefined) return
  const abort = new AbortController()
  loginAbort = abort
  setAgentAuthState({ ...getAgentAuthState(), login: { provider }, error: undefined })
  try {
    const body = await openLoginStream(abort.signal, provider, authType)
    let eventId = 0
    for await (const event of readSse(body)) {
      if (loginAbort !== abort) return
      // oxlint-disable-next-line no-await-in-loop -- login SSE events must be handled strictly in order
      if (await handleLoginEvent(event, ++eventId)) return
    }
    throw new Error('The provider closed the sign-in connection.')
  } catch (error) {
    if (loginAbort === abort && !getAgentAuthState().login?.cancelling) {
      setAgentAuthState({
        ...getAgentAuthState(),
        error: error instanceof Error ? error.message : String(error),
      })
    }
  } finally {
    if (loginAbort === abort && !getAgentAuthState().login?.cancelling) abortPendingLogin()
  }
}

async function handleLoginEvent(event: SseEvent, id: number): Promise<boolean> {
  const decoded = LoginEvent.assert({ event: event.event, data: JSON.parse(event.data) })
  switch (decoded.event) {
    case 'auth_url':
      await openUrl(decoded.data.url)
      break
    case 'device_code':
      updateLogin({ prompt: { ...decoded, id } })
      await openUrl(decoded.data.verificationUri).catch(() => undefined)
      break
    case 'select':
      if (decoded.data.options.some((option) => option.id === BROWSER_METHOD)) {
        await ensureOk(agentClient.auth.login.select.$post({ json: { option: BROWSER_METHOD } }))
      } else {
        updateLogin({ prompt: { ...decoded, id } })
      }
      break
    case 'paste':
      updateLogin({ prompt: { ...decoded, id } })
      break
    case 'progress':
      updateLogin({ progress: decoded.data.message })
      break
    case 'done':
      await refreshAgentAuth({ strict: true })
      return true
    case 'error':
      throw new Error(decoded.data.message)
  }
  return false
}

const STALE_LOGIN_RETRIES = 5
const STALE_LOGIN_DELAY_MS = 200

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

async function openLoginStream(
  signal: AbortSignal,
  provider: string,
  authType: 'oauth' | 'api_key',
): Promise<ReadableStream> {
  const response = await postLoginReplacingStale(signal, provider, authType, STALE_LOGIN_RETRIES)
  if (!response.ok) {
    throw await sidecarError(response)
  }
  if (response.body === null) {
    throw new Error('login stream unavailable')
  }
  return response.body
}

async function postLoginReplacingStale(
  signal: AbortSignal,
  provider: string,
  authType: 'oauth' | 'api_key',
  retries: number,
): Promise<Response> {
  const response = await postLogin(signal, provider, authType)
  if (response.status !== 409 || retries === 0) return response
  await ensureOk(agentClient.auth.login.cancel.$post({ json: null }))
  await delay(STALE_LOGIN_DELAY_MS)
  return postLoginReplacingStale(signal, provider, authType, retries - 1)
}

function postLogin(signal: AbortSignal, provider: string, authType: 'oauth' | 'api_key') {
  return agentClient.auth.login.$post({ json: { provider, type: authType } }, { init: { signal } })
}

type Login = NonNullable<AgentAuthState['login']>

function updateLogin(patch: Partial<Login>) {
  const state = getAgentAuthState()
  if (state.login) setAgentAuthState({ ...state, login: { ...state.login, ...patch } })
}

async function submitAgentPaste(input: string): Promise<void> {
  const abort = loginAbort
  const prompt = getAgentAuthState().login?.prompt
  if (!abort || prompt?.event !== 'paste') return
  await ensureOk(
    agentClient.auth.login.paste.$post({ json: { input } }, { init: { signal: abort.signal } }),
  )
  if (loginAbort === abort && getAgentAuthState().login?.prompt === prompt) {
    updateLogin({ prompt: undefined })
  }
}

async function submitAgentLoginSelect(option: string): Promise<void> {
  const abort = loginAbort
  const prompt = getAgentAuthState().login?.prompt
  if (!abort || prompt?.event !== 'select') return
  await ensureOk(
    agentClient.auth.login.select.$post({ json: { option } }, { init: { signal: abort.signal } }),
  )
  if (loginAbort === abort && getAgentAuthState().login?.prompt === prompt) {
    updateLogin({ prompt: undefined })
  }
}

async function cancelAgentLogin(): Promise<void> {
  const abort = loginAbort
  if (!abort || getAgentAuthState().login?.cancelling) return
  updateLogin({ cancelling: true, cancelFailed: false })
  try {
    await ensureOk(agentClient.auth.login.cancel.$post({ json: null }))
    if (loginAbort === abort) abortPendingLogin()
  } catch {
    if (loginAbort === abort) updateLogin({ cancelling: false, cancelFailed: true })
  }
}

export {
  abortPendingLogin,
  cancelAgentLogin,
  startAgentLogin,
  submitAgentLoginSelect,
  submitAgentPaste,
}
