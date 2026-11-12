import { invoke } from '@tauri-apps/api/core'
import { openUrl } from '@tauri-apps/plugin-opener'

/**
 * Claude credential custody for the desktop app (spec #18).
 *
 * The Claude OAuth credential lives in two places only:
 * - the OS keychain, under `claude-oauth`, via the shell's generalized
 *   keychain commands (never localStorage, never a file — in particular
 *   never pi's auth.json, which the sidecar is architecturally unable to
 *   write);
 * - the sidecar's memory, injected on startup via POST /auth/session.
 *
 * Rotation forwarding: pi has no rotation event, so the sidecar observes
 * every credential write through its custom CredentialStore.modify hook and
 * forwards it on `GET /auth/rotations` (SSE: `credential` / `deleted`). This
 * module subscribes to that stream and mirrors every event into the keychain,
 * so refresh-token rotations survive across restarts. The login stream's
 * terminal `done` event carries the credential too and is written to the
 * keychain directly.
 */

/** Keychain entry for the Claude OAuth credential. */
export const CLAUDE_KEYCHAIN_KEY = 'claude-oauth'

/** Base URL of the local agent sidecar. */
export const agentUrl: string = import.meta.env.VITE_AGENT_URL ?? 'http://127.0.0.1:8788'

export interface ClaudeCredential {
  type: 'oauth'
  refresh: string
  access: string
  expires: number
}

export interface ClaudeAuthState {
  status: 'unknown' | 'logged-out' | 'logging-in' | 'logged-in' | 'error'
  /** Progress line from the sidecar while status === 'logging-in'. */
  progress?: string
  /** Paste fallback is pending: `submitClaudePaste` will feed it. */
  pastePending?: { message: string; placeholder?: string }
  error?: string
}

type Listener = () => void

const listeners = new Set<Listener>()

let state: ClaudeAuthState = { status: 'unknown' }
let restored = false
let rotationsStarted = false
let loginAbort: AbortController | undefined

function emit() {
  for (const listener of listeners) {
    listener()
  }
}

function setState(next: ClaudeAuthState) {
  state = next
  emit()
}

/** Subscribes to Claude auth state changes; returns an unsubscribe function. */
export function subscribeClaudeAuth(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getClaudeAuthState(): ClaudeAuthState {
  return state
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

// ---------------------------------------------------------------------------
// Keychain custody (generalized shell keychain commands, mirroring lib/auth.ts)
// ---------------------------------------------------------------------------

/** Reads and validates the credential from the OS keychain, if present. */
export async function readClaudeCredential(): Promise<ClaudeCredential | undefined> {
  const raw = await invoke<string | null>('keychain_get_token', { key: CLAUDE_KEYCHAIN_KEY })
  if (!raw) {
    return undefined
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    return isClaudeCredential(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

async function writeClaudeCredential(credential: ClaudeCredential): Promise<void> {
  await invoke('keychain_set_token', {
    key: CLAUDE_KEYCHAIN_KEY,
    token: JSON.stringify(credential),
  })
}

async function deleteClaudeCredential(): Promise<void> {
  await invoke('keychain_delete_token', { key: CLAUDE_KEYCHAIN_KEY })
}

// ---------------------------------------------------------------------------
// Sidecar HTTP API
// ---------------------------------------------------------------------------

async function request(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(`${agentUrl}${path}`, init)
  if (!response.ok) {
    const body = (await response.json().catch(() => undefined)) as { error?: string } | undefined
    throw new Error(body?.error ?? `sidecar request failed: ${response.status}`)
  }
  return response
}

/**
 * App-start wiring (call once from bootstrap): inject the keychain credential
 * into the sidecar session, then mirror sidecar credential writes (rotations,
 * logout) back into the keychain. Idempotent and best-effort per step — the
 * app must start cleanly when the sidecar is not up yet.
 */
export async function restoreClaudeSession(): Promise<void> {
  if (restored) {
    return
  }
  restored = true

  try {
    const credential = await readClaudeCredential()
    if (credential) {
      await injectClaudeCredential(credential)
      setState({ status: 'logged-in' })
    } else {
      const status = (await (await request('/auth/status')).json()) as { authenticated?: boolean }
      setState({ status: status.authenticated ? 'logged-in' : 'logged-out' })
    }
  } catch {
    // Sidecar unreachable (e.g. not launched yet): stay 'unknown' and let the
    // login flow retry injection.
    setState({ status: 'logged-out' })
  }

  startRotationMirror()
}

async function injectClaudeCredential(credential: ClaudeCredential): Promise<void> {
  await request('/auth/session', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(credential),
  })
}

/**
 * Keeps the keychain in sync with the sidecar: every credential write the
 * sidecar observes (login, rotation, injection) is stored under
 * `claude-oauth`; `deleted` removes the entry. Survives refresh-token
 * rotations, which pi otherwise only performs in sidecar memory.
 */
function startRotationMirror(): void {
  if (rotationsStarted) {
    return
  }
  rotationsStarted = true

  const connect = async () => {
    let response: Response
    try {
      response = await fetch(`${agentUrl}/auth/rotations`)
    } catch {
      return // sidecar down; retry on next restore/login
    }
    if (!response.body) {
      return
    }
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      buffer += decoder.decode(value, { stream: true })
      let boundary = buffer.indexOf('\n\n')
      while (boundary !== -1) {
        const raw = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        const event = /^event: (.*)$/m.exec(raw)?.[1]
        const data = raw
          .split('\n')
          .filter((line) => line.startsWith('data: '))
          .map((line) => line.slice(6))
          .join('\n')
        if (event === 'credential') {
          const parsed: unknown = JSON.parse(data)
          if (isClaudeCredential(parsed)) {
            await writeClaudeCredential(parsed).catch(() => undefined)
            setState({ status: 'logged-in' })
          }
        } else if (event === 'deleted') {
          await deleteClaudeCredential().catch(() => undefined)
          setState({ status: 'logged-out' })
        }
        boundary = buffer.indexOf('\n\n')
      }
    }
  }

  void connect()
}

export interface ClaudeLoginHandlers {
  onProgress?: (message: string) => void
  /** Called when the paste fallback is pending; show UI on demand. */
  onPastePrompt?: (prompt: { message: string; placeholder?: string }) => void
}

/**
 * Starts Claude OAuth login: the sidecar runs pi's stock Anthropic flow and
 * streams progress. The system browser opens from the `auth_url` event.
 * Resolves with the credential on success (also written to the keychain);
 * rejects with an Error on failure or cancel.
 */
export async function startClaudeLogin(
  handlers: ClaudeLoginHandlers = {},
): Promise<ClaudeCredential> {
  loginAbort?.abort()
  const abort = new AbortController()
  loginAbort = abort
  setState({ status: 'logging-in' })

  const response = await fetch(`${agentUrl}/auth/login`, { method: 'POST', signal: abort.signal })
  if (!response.ok) {
    const body = (await response.json().catch(() => undefined)) as { error?: string } | undefined
    setState({ status: 'error', error: body?.error ?? `login failed: ${response.status}` })
    throw new Error(body?.error ?? `login failed: ${response.status}`)
  }

  if (!response.body) {
    setState({ status: 'error', error: 'login stream unavailable' })
    throw new Error('login stream unavailable')
  }
  const { promise, resolve, reject } = Promise.withResolvers<ClaudeCredential>()

  void promise.then(
    async (cred) => {
      await writeClaudeCredential(cred).catch(() => undefined)
      setState({ status: 'logged-in' })
    },
    (error: unknown) => {
      setState({ status: 'error', error: error instanceof Error ? error.message : String(error) })
    },
  )

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) {
        reject(new Error('login stream closed before completion'))
        break
      }
      buffer += decoder.decode(value, { stream: true })
      let boundary = buffer.indexOf('\n\n')
      while (boundary !== -1) {
        const raw = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        const event = /^event: (.*)$/m.exec(raw)?.[1]
        const data = raw
          .split('\n')
          .filter((line) => line.startsWith('data: '))
          .map((line) => line.slice(6))
          .join('\n')
        if (event === 'auth_url') {
          const parsed: { url?: string } = JSON.parse(data)
          if (parsed.url) {
            // pi never opens a browser itself; the gui opens the system
            // browser from the forwarded auth_url event.
            await openUrl(parsed.url)
          }
        } else if (event === 'progress') {
          const parsed: { message?: string } = JSON.parse(data)
          handlers.onProgress?.(parsed.message ?? '')
          setState({ status: 'logging-in', progress: parsed.message })
        } else if (event === 'paste') {
          const parsed: { message?: string; placeholder?: string } = JSON.parse(data)
          const prompt = { message: parsed.message ?? '', placeholder: parsed.placeholder }
          handlers.onPastePrompt?.(prompt)
          setState({ status: 'logging-in', pastePending: prompt })
        } else if (event === 'done') {
          const parsed: { credential?: unknown } = JSON.parse(data)
          if (isClaudeCredential(parsed.credential)) {
            resolve(parsed.credential)
          } else {
            reject(new Error('login completed without a credential'))
          }
        } else if (event === 'error') {
          const parsed: { message?: string } = JSON.parse(data)
          reject(new Error(parsed.message ?? 'login failed'))
        }
        boundary = buffer.indexOf('\n\n')
      }
    }
  } catch (error) {
    reject(error instanceof Error ? error : new Error(String(error)))
  }

  return promise
}

/** Feeds pasted input (code or redirect URL) into the pending paste prompt. */
export async function submitClaudePaste(input: string): Promise<void> {
  await request('/auth/login/paste', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ input }),
  })
}

/** Cancels an in-flight login (best effort). */
export async function cancelClaudeLogin(): Promise<void> {
  loginAbort?.abort()
  await request('/auth/login/cancel', { method: 'POST' }).catch(() => undefined)
}

/**
 * Signs out of Claude: drops the sidecar's in-memory session and deletes the
 * keychain entry (the rotation stream also forwards `deleted`, making the
 * keychain delete idempotent).
 */
export async function signOutClaude(): Promise<void> {
  loginAbort?.abort()
  await request('/auth/logout', { method: 'POST' }).catch(() => undefined)
  await deleteClaudeCredential().catch(() => undefined)
  setState({ status: 'logged-out' })
}
