import {
  deleteClaudeCredential,
  readClaudeCredential,
  writeClaudeCredential,
} from './claude-auth-keychain'
import { abortPendingLogin } from './claude-auth-login'
import { request } from './claude-auth-sidecar'
import { agentUrl, isClaudeCredential, setClaudeAuthState } from './claude-auth-state'
import type { ClaudeCredential } from './claude-auth-state'
import { readSse } from './sse'
import type { SseEvent } from './sse'

/**
 * App-start wiring and the keychain mirror (spec #18): injects the keychain
 * credential into the sidecar session on launch, then keeps the keychain in
 * sync with the sidecar — every credential write the sidecar observes
 * (login, rotation, injection) is stored under `claude-oauth`; `deleted`
 * removes the entry. Survives refresh-token rotations, which pi otherwise
 * only performs in sidecar memory.
 */

let restored = false
let rotationsStarted = false

async function injectClaudeCredential(credential: ClaudeCredential): Promise<void> {
  await request('/auth/session', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(credential),
  })
}

/**
 * App-start wiring (call once from bootstrap): inject the keychain credential
 * into the sidecar session, then mirror sidecar credential writes (rotations,
 * logout) back into the keychain. Idempotent and best-effort per step — the
 * app must start cleanly when the sidecar is not up yet.
 *
 * @returns {Promise<void>}
 */
async function restoreClaudeSession(): Promise<void> {
  if (restored) {
    return
  }
  restored = true

  await restoreFromKeychainOrStatus()
  startRotationMirror()
}

async function restoreFromKeychainOrStatus(): Promise<void> {
  try {
    const credential = await readClaudeCredential()
    if (credential) {
      await injectClaudeCredential(credential)
      setClaudeAuthState({ status: 'logged-in' })
    } else {
      await syncStatusFromSidecar()
    }
  } catch {
    // Sidecar unreachable (e.g. not launched yet): stay 'unknown' and let the
    // login flow retry injection.
    setClaudeAuthState({ status: 'logged-out' })
  }
}

async function syncStatusFromSidecar(): Promise<void> {
  const response = await request('/auth/status')
  const status = (await response.json()) as { authenticated?: boolean }
  setClaudeAuthState({ status: status.authenticated ? 'logged-in' : 'logged-out' })
}

function startRotationMirror(): void {
  if (rotationsStarted) {
    return
  }
  rotationsStarted = true

  void mirrorRotations()
}

async function mirrorRotations(): Promise<void> {
  const response = await openRotationStream()
  if (!response?.body) {
    // Sidecar down (or empty body); retry on next restore/login.
    return
  }
  for await (const event of readSse(response.body)) {
    // oxlint-disable-next-line no-await-in-loop -- keychain writes must apply in stream order
    await applyRotationEvent(event)
  }
}

async function openRotationStream(): Promise<Response | undefined> {
  try {
    return await fetch(`${agentUrl}/auth/rotations`)
  } catch {
    return undefined
  }
}

async function applyRotationEvent(event: SseEvent): Promise<void> {
  if (event.event === 'credential') {
    const parsed: unknown = JSON.parse(event.data)
    if (isClaudeCredential(parsed)) {
      await writeClaudeCredential(parsed).catch(() => {})
      setClaudeAuthState({ status: 'logged-in' })
    }
  } else if (event.event === 'deleted') {
    await deleteClaudeCredential().catch(() => {})
    setClaudeAuthState({ status: 'logged-out' })
  }
}

/**
 * Signs out of Claude: drops the sidecar's in-memory session and deletes the
 * keychain entry (the rotation stream also forwards `deleted`, making the
 * keychain delete idempotent).
 *
 * @returns {Promise<void>}
 */
async function signOutClaude(): Promise<void> {
  abortPendingLogin()
  await request('/auth/logout', { method: 'POST' }).catch(() => {})
  await deleteClaudeCredential().catch(() => {})
  setClaudeAuthState({ status: 'logged-out' })
}

export { restoreClaudeSession, signOutClaude }
