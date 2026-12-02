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

const agentUrl: string = import.meta.env.VITE_AGENT_URL ?? 'http://127.0.0.1:8788'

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
  agentUrl,
  getAgentAuthState,
  PROVIDER_LABELS,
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
