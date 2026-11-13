import { invoke } from '@tauri-apps/api/core'

/**
 * Session token store: the bearer token lives in memory (this module) and in
 * the OS keychain (via the shell's keyring commands). It is never persisted
 * to localStorage or any other web-visible storage.
 */

type Listener = () => void

const listeners = new Set<Listener>()

let token = undefined as string | undefined
let pending = false
let restored = false

function emit() {
  for (const listener of listeners) {
    listener()
  }
}

/**
 * Subscribes to auth state changes.
 *
 * @param {Listener} listener - called on every auth state change.
 * @returns {() => void} an unsubscribe function.
 */
function subscribe(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getToken(): string | undefined {
  return token
}

function isPending(): boolean {
  return pending
}

/**
 * Reads the token from the OS keychain at launch so restarts stay signed in.
 * Idempotent; safe to call once from app bootstrap.
 */
async function restoreSession(): Promise<void> {
  if (restored) {
    return
  }
  restored = true
  token = (await invoke<string | null>('keychain_get_token', { key: 'auth-token' })) ?? undefined
  emit()
}

function setSession(newToken: string): void {
  token = newToken
  emit()
}

function setPending(value: boolean): void {
  pending = value
  emit()
}

/**
 * Signs out: invalidates the session server-side (best effort — the local
 * token is dropped either way) and deletes the keychain entry.
 *
 * @param {string} serverUrl - the server base URL for session invalidation.
 */
async function signOut(serverUrl: string): Promise<void> {
  const current = token
  if (current) {
    try {
      await fetch(`${serverUrl}/api/auth/sign-out`, {
        method: 'POST',
        headers: { authorization: `Bearer ${current}` },
      })
    } catch {
      // Offline or unreachable server: still clear local credentials.
    }
  }
  token = undefined
  await invoke('keychain_delete_token', { key: 'auth-token' })
  emit()
}

export { getToken, isPending, restoreSession, setPending, setSession, signOut, subscribe }
