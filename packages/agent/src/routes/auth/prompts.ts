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

interface LoginState {
  controller: AbortController
  resolvePaste: ((input: string) => void) | undefined
  rejectPaste: ((error: Error) => void) | undefined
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
  const promptType = prompt.type
  if (prompt.type === 'select') {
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
