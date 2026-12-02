/**
 * Agent auth state store (spec #21, tickets #25/#26; typed against the
 * shared contract in #31): the observable state machine the UI subscribes
 * to, plus the sidecar URL and the active model selection + picker catalog
 * shared by the login, session, picker, and chat modules. The wire shapes
 * (accounts, providers, models, selection) are the contract package's
 * inferred types, never hand-maintained here. Provider credentials live in
 * the sidecar's credential store; the gui never touches them.
 */

import type {
  ActiveModelSelection,
  ModelOption,
  ProviderAccount,
  ProviderDescriptor,
  ProviderModels,
  ReLoginAccount,
} from '@moko/agent-contract'
import { invoke } from '@tauri-apps/api/core'

interface AgentConnection {
  url: string
  token: string | null
}

const loopbackAgentUrl = 'http://127.0.0.1:8788'

const loopbackConnection: AgentConnection = { url: loopbackAgentUrl, token: null }

let connectionError: string | undefined

function validatedConnection(discovered: AgentConnection): AgentConnection {
  if (typeof discovered.token !== 'string' || discovered.token.trim() === '') {
    throw new Error('desktop agent connection did not provide a bearer token')
  }
  const url = new URL(discovered.url)
  const loopbackHosts = ['127.0.0.1', 'localhost', '[::1]']
  if (
    url.protocol !== 'http:' ||
    !loopbackHosts.includes(url.hostname) ||
    url.username !== '' ||
    url.password !== '' ||
    url.pathname !== '/' ||
    url.search !== '' ||
    url.hash !== ''
  ) {
    throw new Error('desktop agent connection has an invalid loopback origin')
  }
  return { url: url.origin, token: discovered.token }
}

async function resolveAgentConnection(): Promise<AgentConnection> {
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    try {
      const discovered = await invoke<AgentConnection>('agent_connection')
      const connection = validatedConnection(discovered)
      connectionError = undefined
      return connection
    } catch (cause) {
      connectionError = cause instanceof Error ? cause.message : String(cause)
      throw new Error(`could not discover the local agent connection: ${connectionError}`)
    }
  }
  if (import.meta.env.MODE === 'test') {
    return loopbackConnection
  }
  connectionError = 'agent connection discovery requires the desktop shell'
  throw new Error(`could not discover the local agent connection: ${connectionError}`)
}

function getAgentConnectionError(): string | undefined {
  return connectionError
}

interface AgentAuthState {
  status: 'unknown' | 'logged-out' | 'logging-in' | 'logged-in' | 'error'
  accounts: ProviderAccount[]
  reLogin: ReLoginAccount[]
  selection?: ActiveModelSelection | null
  models?: ProviderModels[]
  providers?: ProviderDescriptor[]
  progress?: string
  deviceCodePending?: { userCode: string; verificationUri: string }
  pastePending?: { message: string; placeholder?: string }
  selectPrompt?: {
    message: string
    options: { id: string; label: string; description?: string }[]
  }
  error?: string
}

type AgentAuthListener = () => void

const listeners = new Set<AgentAuthListener>()

let state: AgentAuthState = { status: 'unknown', accounts: [], reLogin: [] }

function emit() {
  for (const listener of listeners) {
    listener()
  }
}

function getAgentAuthState(): AgentAuthState {
  return state
}

function subscribeAgentAuth(listener: AgentAuthListener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function setAgentAuthState(next: AgentAuthState): void {
  state = next
  emit()
}

const PROVIDER_LABELS: Record<string, string> = {
  anthropic: 'Claude',
  'kimi-coding': 'Kimi',
  'openai-codex': 'Codex (ChatGPT)',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  groq: 'Groq',
  deepseek: 'DeepSeek',
  xai: 'xAI',
  google: 'Google',
  mistral: 'Mistral',
  together: 'Together',
}

function accountLabel(account: ProviderAccount): string {
  if (account.type === 'api_key') {
    return `${PROVIDER_LABELS[account.provider] ?? account.provider} API key`
  }
  return account.email ?? account.orgName ?? PROVIDER_LABELS[account.provider] ?? account.provider
}

export {
  accountLabel,
  getAgentAuthState,
  getAgentConnectionError,
  loopbackAgentUrl,
  PROVIDER_LABELS,
  resolveAgentConnection,
  setAgentAuthState,
  subscribeAgentAuth,
  type ActiveModelSelection,
  type AgentAuthListener,
  type AgentAuthState,
  type ModelOption,
  type ProviderAccount,
  type ProviderDescriptor,
  type ProviderModels,
  type ReLoginAccount,
}
