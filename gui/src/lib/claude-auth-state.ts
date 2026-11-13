/**
 * Claude auth state store (spec #18): the observable state machine the UI
 * subscribes to, plus the type guards and constants shared by the keychain,
 * sidecar, and login modules.
 */

/** Keychain entry for the Claude OAuth credential. */
const CLAUDE_KEYCHAIN_KEY = 'claude-oauth'

/** Base URL of the local agent sidecar. */
const agentUrl: string = import.meta.env.VITE_AGENT_URL ?? 'http://127.0.0.1:8788'

interface ClaudeCredential {
  type: 'oauth'
  refresh: string
  access: string
  expires: number
}

interface ClaudeAuthState {
  status: 'unknown' | 'logged-out' | 'logging-in' | 'logged-in' | 'error'
  /** Progress line from the sidecar while status === 'logging-in'. */
  progress?: string
  /** Paste fallback is pending: `submitClaudePaste` will feed it. */
  pastePending?: { message: string; placeholder?: string }
  error?: string
}

type ClaudeAuthListener = () => void

const listeners = new Set<ClaudeAuthListener>()

let state: ClaudeAuthState = { status: 'unknown' }

function emit() {
  for (const listener of listeners) {
    listener()
  }
}

/**
 * The current Claude auth state.
 *
 * @returns {ClaudeAuthState} the current state.
 */
function getClaudeAuthState(): ClaudeAuthState {
  return state
}

/**
 * Subscribes to Claude auth state changes; returns an unsubscribe function.
 *
 * @param {ClaudeAuthListener} listener - called on every auth state change.
 * @returns {() => void} an unsubscribe function.
 */
function subscribeClaudeAuth(listener: ClaudeAuthListener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * Replaces the auth state and notifies subscribers.
 *
 * @param {ClaudeAuthState} next - the new state.
 * @returns {void}
 */
function setClaudeAuthState(next: ClaudeAuthState): void {
  state = next
  emit()
}

function isClaudeCredential(value: unknown): value is ClaudeCredential {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const candidate = value as Record<string, unknown>
  return (
    candidate.type === 'oauth' &&
    typeof candidate.refresh === 'string' &&
    typeof candidate.access === 'string' &&
    typeof candidate.expires === 'number'
  )
}

export {
  agentUrl,
  CLAUDE_KEYCHAIN_KEY,
  getClaudeAuthState,
  isClaudeCredential,
  setClaudeAuthState,
  subscribeClaudeAuth,
  type ClaudeAuthListener,
  type ClaudeAuthState,
  type ClaudeCredential,
}
