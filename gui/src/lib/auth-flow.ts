import { invoke } from '@tauri-apps/api/core'
import { openUrl } from '@tauri-apps/plugin-opener'

import { setPending, setSession } from './auth'
import { serverUrl } from './orpc'

/**
 * End-to-end GitHub sign-in flow (spec auth flow steps 1-6):
 *
 * 1. The app generates a PKCE pair and calls better-auth's social sign-in
 *    with `disableRedirect` and a callbackURL pointing at the server's
 *    desktop-handoff endpoint; the challenge rides in the callbackURL query,
 *    which better-auth preserves through the OAuth state.
 * 2. The returned GitHub authorize URL opens in the system browser.
 * 3. After approval, the server redirects the browser to
 *    `moko://auth/callback?code=…` — the deep-link plugin delivers that URL
 *    to the running app (single-instance plugin ensures no second process).
 * 4. The app exchanges code + verifier for the bearer token; the server
 *    verifies hash(verifier) against the stored challenge and consumes the
 *    code exactly once.
 * 5. The token goes to the OS keychain; the in-memory store updates.
 */

// A bit longer than the server's ~60s handoff-code TTL.
const FLOW_TIMEOUT_MS = 90_000

interface PendingFlow {
  verifier: string
  resolve: () => void
  reject: (error: Error) => void
  timeout: ReturnType<typeof setTimeout>
}

let pendingFlow = undefined as PendingFlow | undefined

function base64url(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCodePoint(byte)
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '')
}

/** RFC 7636 pair: verifier = 32 random bytes base64url; challenge = base64url(SHA-256(verifier)).
 * @returns {Promise<{ verifier: string; challenge: string }>} the PKCE pair.
 */
async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return { verifier, challenge: base64url(digest) }
}

async function exchangeCode(code: string, verifier: string): Promise<string> {
  const response = await fetch(`${serverUrl}/api/auth/desktop-exchange`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, verifier }),
  })
  if (!response.ok) {
    throw new Error(`code exchange failed: ${response.status}`)
  }
  const data = (await response.json()) as { token: string }
  return data.token
}

/**
 * Asks the server for the GitHub authorize URL, carrying the PKCE challenge
 * in the handoff callbackURL.
 *
 * @param {string} challenge - the PKCE challenge to bind to the handoff code.
 * @returns {Promise<string>} the GitHub authorization URL.
 */
async function requestAuthorizeUrl(challenge: string): Promise<string> {
  const response = await fetch(`${serverUrl}/api/auth/sign-in/social`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      provider: 'github',
      disableRedirect: true,
      callbackURL: `${serverUrl}/api/auth/desktop-handoff?challenge=${encodeURIComponent(challenge)}`,
    }),
  })
  if (!response.ok) {
    throw new Error(`sign-in request failed: ${response.status}`)
  }
  const data = (await response.json()) as { url?: string }
  if (!data.url) {
    throw new Error('sign-in response missing authorize URL')
  }
  return data.url
}

/**
 * Registers the pending flow and waits for the deep link to settle it.
 *
 * @param {string} verifier - the PKCE verifier matching the sent challenge.
 * @returns {Promise<void>} settles when the deep link has been exchanged.
 */
async function waitForDeepLink(verifier: string): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>()
  const timeout = setTimeout(() => {
    if (pendingFlow) {
      pendingFlow = undefined
      setPending(false)
      reject(new Error('sign-in timed out'))
    }
  }, FLOW_TIMEOUT_MS)
  pendingFlow = { verifier, resolve, reject, timeout }
  await promise
}

/**
 * Starts the sign-in flow.
 *
 * @returns {Promise<void>} settles when the deep link arrives and the token
 * is stored, or when the flow errors/times out. Rejects if a flow is already
 * in progress.
 */
async function startGitHubSignIn(): Promise<void> {
  if (pendingFlow) {
    throw new Error('sign-in already in progress')
  }
  const { verifier, challenge } = await createPkcePair()
  const authorizeUrl = await requestAuthorizeUrl(challenge)

  setPending(true)
  try {
    await openUrl(authorizeUrl)
  } catch (error) {
    setPending(false)
    throw error instanceof Error ? error : new Error(String(error))
  }
  await waitForDeepLink(verifier)
}

/**
 * Completes the pending flow with the code from the deep link: exchanges it
 * for the bearer token, stores the token in the keychain, and settles the
 * flow promise.
 *
 * @param {PendingFlow} flow - the pending sign-in flow.
 * @param {string | null} code - the single-use handoff code, if present.
 */
async function completeFlow(flow: PendingFlow, code: string | null): Promise<void> {
  clearTimeout(flow.timeout)
  try {
    if (!code) {
      throw new Error('deep link missing code')
    }
    const token = await exchangeCode(code, flow.verifier)
    await invoke('keychain_set_token', { token })
    setSession(token)
    flow.resolve()
  } catch (error) {
    flow.reject(error instanceof Error ? error : new Error(String(error)))
  } finally {
    setPending(false)
  }
}

/**
 * Routes a deep link to the pending flow. Registered at app bootstrap;
 * no-ops unless a sign-in is in progress (also covers links received while
 * the app was starting, via `getCurrent`).
 *
 * @param {string} url - the deep-link URL delivered by the OS.
 * @returns {Promise<void>} resolves when the flow promise has settled.
 */
async function handleDeepLink(url: string): Promise<void> {
  if (!url.startsWith('moko://auth/callback')) {
    return
  }
  const flow = pendingFlow
  if (!flow) {
    return
  }
  pendingFlow = undefined
  await completeFlow(flow, new URL(url).searchParams.get('code'))
}

export { handleDeepLink, startGitHubSignIn }
