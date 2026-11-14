import type { AuthEvent, AuthPrompt } from '@earendil-works/pi-ai'
import type { LoginSelectOption } from '@moko/agent-contract'
import {
  LoginAuthUrlPayload,
  LoginDeviceCodePayload,
  LoginPastePayload,
  LoginProgressPayload,
  LoginSelectPayload,
} from '@moko/agent-contract'
import type { SSEStreamingApi } from 'hono/streaming'

import { checked } from '../shared.js'

/**
 * The in-flight login's pending-prompt state. The SSE stream registers the
 * resolvers while awaiting pi's prompt; the matching answer endpoint feeds
 * the value in, and the cancel endpoint aborts the whole login.
 */
interface LoginState {
  controller: AbortController
  /** Resolves pi's pending `manual_code`/`secret`/`text` prompt with the pasted input. */
  resolvePaste: ((input: string) => void) | undefined
  rejectPaste: ((error: Error) => void) | undefined
  /** Resolves pi's pending `select` prompt with the chosen option id. */
  resolveSelect: ((option: string) => void) | undefined
  rejectSelect: ((error: Error) => void) | undefined
}

interface LoginRegistry {
  current: LoginState | undefined
}

function notifyLoginEvent(stream: SSEStreamingApi, event: unknown): void {
  const authEvent = event as AuthEvent
  if (authEvent.type === 'auth_url') {
    const payload = checked(LoginAuthUrlPayload, {
      url: authEvent.url,
      // Optional keys arrive undefined from pi and are omitted, not
      // serialized as null — the contract's optional keys match.
      ...(authEvent.instructions === undefined ? {} : { instructions: authEvent.instructions }),
    })
    void stream.writeSSE({ event: 'auth_url', data: JSON.stringify(payload) })
  } else if (authEvent.type === 'progress' || authEvent.type === 'info') {
    const payload = checked(LoginProgressPayload, { message: authEvent.message })
    void stream.writeSSE({
      event: 'progress',
      data: JSON.stringify(payload),
    })
  } else if (authEvent.type === 'device_code') {
    // pi's device flow: the gui shows the user code and where to enter it.
    // The verification URI is opened from here like auth_url (the event is
    // the flow's browser instruction); the payload keeps the gui display-only.
    const payload = checked(LoginDeviceCodePayload, {
      userCode: authEvent.userCode,
      verificationUri: authEvent.verificationUri,
      ...(authEvent.intervalSeconds === undefined
        ? {}
        : { intervalSeconds: authEvent.intervalSeconds }),
      ...(authEvent.expiresInSeconds === undefined
        ? {}
        : { expiresInSeconds: authEvent.expiresInSeconds }),
    })
    void stream.writeSSE({
      event: 'device_code',
      data: JSON.stringify(payload),
    })
  }
}

// Awaits the user's answer to a pending prompt, rejecting when the login is
// cancelled underneath it. The same wire carries the OAuth manual-code
// fallback and the API-key prompt — both are a single pasted string fed
// through POST /auth/login/paste — and the forwarded login-method `select`.
function pendingAnswer(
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
  // Read the tag before narrowing: the variant checks below exhaust
  // AuthPrompt, so by the final line `prompt` has narrowed to never and its
  // properties are inaccessible. Capturing the tag up front lets the
  // rejection still name the offending type.
  const promptType = prompt.type
  if (prompt.type === 'select') {
    // pi's OAuth flows open with a mandatory login-method select (Anthropic:
    // browser vs copy-code; OpenAI Codex: browser vs device code). It is
    // forwarded to the gui as a `select` event instead of being hardcoded:
    // POST /auth/login/select feeds the picked option id back.
    const options: LoginSelectOption[] = prompt.options.map((option) => ({
      id: option.id,
      label: option.label,
      ...(option.description === undefined ? {} : { description: option.description }),
    }))
    const payload = checked(LoginSelectPayload, { message: prompt.message, options })
    void stream.writeSSE({
      event: 'select',
      data: JSON.stringify(payload),
    })
    return pendingAnswer(prompt, (resolve, reject) => {
      state.resolveSelect = resolve
      state.rejectSelect = reject
    })
  }
  if (prompt.type === 'manual_code' || prompt.type === 'secret' || prompt.type === 'text') {
    // Surfaces availability; the gui decides when to show the input UI (e.g.
    // only on "use paste instead").
    const payload = checked(LoginPastePayload, {
      message: prompt.message,
      ...(prompt.placeholder === undefined ? {} : { placeholder: prompt.placeholder }),
    })
    void stream.writeSSE({
      event: 'paste',
      data: JSON.stringify(payload),
    })
    return pendingAnswer(prompt, (resolve, reject) => {
      state.resolvePaste = resolve
      state.rejectPaste = reject
    })
  }
  return Promise.reject(new Error(`unsupported prompt type: ${promptType}`))
}

export type { LoginRegistry, LoginState }
export { answerPrompt, notifyLoginEvent }
