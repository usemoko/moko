/**
 * Agent auth state store (spec #21, ticket #25): the observable state machine
 * the UI subscribes to, plus the sidecar URL and the provider-account types
 * shared by the login, session, and chat modules. Provider credentials live
 * in the sidecar's credential store; the gui never touches them.
 */

/** Base URL of the local agent sidecar. */
const agentUrl: string = import.meta.env.VITE_AGENT_URL ?? 'http://127.0.0.1:8788'

/** Secret-free account descriptor from the sidecar's /auth/status. */
interface ProviderAccount {
  provider: string
  type: 'oauth' | 'api_key'
  email?: string
  orgName?: string
}

/** An account whose refresh failed definitively: only a re-login recovers it. */
interface ReLoginAccount {
  provider: string
  email?: string
  orgName?: string
  cause: string
}

/** The sidecar's auth status payload. */
interface AgentAuthStatus {
  accounts: ProviderAccount[]
  reLogin: ReLoginAccount[]
}

interface AgentAuthState {
  status: 'unknown' | 'logged-out' | 'logging-in' | 'logged-in' | 'error'
  /** The signed-in provider accounts (status === 'logged-in'). */
  accounts: ProviderAccount[]
  /** Accounts needing a re-login after a failed refresh. */
  reLogin: ReLoginAccount[]
  /** Progress line from the sidecar while status === 'logging-in'. */
  progress?: string
  /** Paste fallback is pending: `submitAgentPaste` will feed it. */
  pastePending?: { message: string; placeholder?: string }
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
}

/**
 * The label for one provider account: its email/org where exposed, else the
 * provider's display name.
 *
 * @param {ProviderAccount} account - the account.
 * @returns {string} the display label.
 */
function accountLabel(account: ProviderAccount): string {
  return account.email ?? account.orgName ?? PROVIDER_LABELS[account.provider] ?? account.provider
}

/**
 * Stable list key for one provider account, mirroring the sidecar's identity
 * key semantics: the (trimmed) email is the primary identity, the org name
 * qualifies it, and an account with no public identity (e.g. an API key)
 * falls back to its provider and credential type.
 *
 * @param {ProviderAccount} account - the account.
 * @returns {string} the stable identity key.
 */
function accountKey(account: ProviderAccount): string {
  const email = account.email?.trim()
  const org = account.orgName?.trim()
  if (email && org) {
    return `${account.provider}:email:${email}|org:${org}`
  }
  if (email) {
    return `${account.provider}:email:${email}`
  }
  if (org) {
    return `${account.provider}:org:${org}`
  }
  return `${account.provider}:${account.type}`
}

export {
  accountKey,
  accountLabel,
  agentUrl,
  getAgentAuthState,
  PROVIDER_LABELS,
  setAgentAuthState,
  subscribeAgentAuth,
  type AgentAuthListener,
  type AgentAuthState,
  type AgentAuthStatus,
  type ProviderAccount,
  type ReLoginAccount,
}
