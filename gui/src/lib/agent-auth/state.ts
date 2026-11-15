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

/** Base URL of the local agent sidecar. */
const agentUrl: string = import.meta.env.VITE_AGENT_URL ?? 'http://127.0.0.1:8788'

interface AgentAuthState {
  status: 'unknown' | 'logged-out' | 'logging-in' | 'logged-in' | 'error'
  /** The signed-in provider accounts (status === 'logged-in'). */
  accounts: ProviderAccount[]
  /** Accounts needing a re-login after a failed refresh. */
  reLogin: ReLoginAccount[]
  /** The resolved active selection (null while none resolves). */
  selection?: ActiveModelSelection | null
  /** The picker catalog (undefined until fetched from /auth/models). */
  models?: ProviderModels[]
  /** The addable providers (undefined until fetched from /auth/providers). */
  providers?: ProviderDescriptor[]
  /** Progress line from the sidecar while status === 'logging-in'. */
  progress?: string
  /** Device flow is polling: show the user code, open the verification URI. */
  deviceCodePending?: { userCode: string; verificationUri: string }
  /** Paste fallback is pending: `submitAgentPaste` will feed it. */
  pastePending?: { message: string; placeholder?: string }
  /** A login-method select is pending: `submitAgentLoginSelect` answers it. */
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

/**
 * The current agent auth state.
 *
 * @returns {AgentAuthState} the current state.
 */
function getAgentAuthState(): AgentAuthState {
  return state
}

/**
 * Subscribes to agent auth state changes; returns an unsubscribe function.
 *
 * @param {AgentAuthListener} listener - called on every auth state change.
 * @returns {() => void} an unsubscribe function.
 */
function subscribeAgentAuth(listener: AgentAuthListener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * Replaces the auth state and notifies subscribers.
 *
 * @param {AgentAuthState} next - the new state.
 * @returns {void}
 */
function setAgentAuthState(next: AgentAuthState): void {
  state = next
  emit()
}

/** Human-readable provider label for sign-in UI. */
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

/**
 * The label for one provider account: its email/org where exposed, a
 * provider-named label for API-key accounts, else the provider's display
 * name.
 *
 * @param {ProviderAccount} account - the account.
 * @returns {string} the display label.
 */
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
