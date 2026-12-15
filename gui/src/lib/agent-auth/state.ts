import type {
  ActiveModelSelection,
  LoginEvent,
  ModelOption,
  ProviderAccount,
  ProviderDescriptor,
  ProviderModels,
  ReLoginAccount,
} from '@moko/agent-contract'
import { invoke } from '@tauri-apps/api/core'

import { AUTH_SNAPSHOT_KEY } from '../boot-markers'
import { clearSignedInSnapshots, readSnapshot, writeSnapshot } from '../startup-snapshot'

interface AgentConnection {
  url: string
  token: string | null
}

const loopbackAgentUrl = 'http://127.0.0.1:8788'

const loopbackConnection: AgentConnection = { url: loopbackAgentUrl, token: null }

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
      return connection
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      throw new Error(`could not discover the local agent connection: ${message}`)
    }
  }
  if (import.meta.env.MODE === 'test') {
    return loopbackConnection
  }
  throw new Error('agent connection discovery requires the desktop shell')
}

interface AgentAuthState {
  status: 'unknown' | 'logged-out' | 'logged-in' | 'error'
  accounts: ProviderAccount[]
  reLogin: ReLoginAccount[]
  selection?: ActiveModelSelection | null
  models?: ProviderModels[]
  providers?: ProviderDescriptor[]
  providersError?: boolean
  login?: {
    provider: string
    progress?: string
    prompt?: Extract<LoginEvent, { event: 'device_code' | 'paste' | 'select' }> & { id: number }
    cancelling?: boolean
    cancelFailed?: boolean
  }
  error?: string
}

type AgentAuthListener = () => void

const listeners = new Set<AgentAuthListener>()

type AuthSnapshot = Pick<
  AgentAuthState,
  'status' | 'accounts' | 'reLogin' | 'selection' | 'models' | 'providers'
>

function isAuthSnapshot(data: unknown): data is AuthSnapshot {
  return (
    typeof data === 'object' &&
    data !== null &&
    'status' in data &&
    data.status === 'logged-in' &&
    'accounts' in data &&
    Array.isArray(data.accounts) &&
    'reLogin' in data &&
    Array.isArray(data.reLogin)
  )
}

function snapshotOf(next: AgentAuthState): AuthSnapshot {
  return {
    status: next.status,
    accounts: next.accounts,
    reLogin: next.reLogin,
    ...(next.selection === undefined ? {} : { selection: next.selection }),
    ...(next.models === undefined ? {} : { models: next.models }),
    ...(next.providers === undefined ? {} : { providers: next.providers }),
  }
}

function persistAuthSnapshot(next: AgentAuthState): void {
  if (next.status === 'logged-out') {
    clearSignedInSnapshots()
  } else if (next.status === 'logged-in') {
    writeSnapshot(AUTH_SNAPSHOT_KEY, snapshotOf(next))
  }
}

let state: AgentAuthState = readSnapshot(AUTH_SNAPSHOT_KEY, isAuthSnapshot) ?? {
  status: 'unknown',
  accounts: [],
  reLogin: [],
}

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
  persistAuthSnapshot(next)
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

function censorEmail(email: string): string {
  const separator = email.lastIndexOf('@')
  if (separator < 0) {
    return email
  }
  const localPart = email.slice(0, separator)
  const domain = email.slice(separator)
  const censoredLocalPart =
    localPart.length > 3
      ? `${localPart.slice(0, 2)}${'*'.repeat(localPart.length - 3)}${localPart.slice(-1)}`
      : localPart
  return `${censoredLocalPart}${domain}`
}

function accountLabel(account: ProviderAccount, { masked = false } = {}): string {
  if (account.type === 'api_key') {
    return `${PROVIDER_LABELS[account.provider] ?? account.provider} API key`
  }
  const email = account.email === undefined || !masked ? account.email : censorEmail(account.email)
  return email ?? account.orgName ?? PROVIDER_LABELS[account.provider] ?? account.provider
}

export {
  accountLabel,
  censorEmail,
  getAgentAuthState,
  loopbackAgentUrl,
  PROVIDER_LABELS,
  resolveAgentConnection,
  setAgentAuthState,
  subscribeAgentAuth,
  type ActiveModelSelection,
  type AgentConnection,
  type AgentAuthListener,
  type AgentAuthState,
  type ModelOption,
  type ProviderAccount,
  type ProviderDescriptor,
  type ProviderModels,
  type ReLoginAccount,
}
