import { expect } from 'vite-plus/test'

import type { App } from '../src/server'
import { BASE_URL, callApp, extractCookies, newChallenge } from './harness'

/** Step 1 of the flow: requests the GitHub sign-in URL and its OAuth state.
 * @param {App} app - the server under test.
 * @param {string} challenge - the app's PKCE challenge.
 * @returns {Promise<{ state: string; cookies: CallOptions['cookies'] }>} OAuth state and cookies.
 */
async function startSocialSignIn(
  app: App,
  challenge: string,
): Promise<{ state: string; cookies: Record<string, string> }> {
  const signIn = await callApp(app, {
    method: 'POST',
    path: '/api/auth/sign-in/social',
    body: {
      provider: 'github',
      disableRedirect: true,
      callbackURL: `${BASE_URL}/api/auth/desktop-handoff?challenge=${encodeURIComponent(challenge)}`,
    },
  })
  expect(signIn.status).toBe(200)
  const signInBody = (await signIn.json()) as { redirect: boolean; url: string }
  expect(signInBody.redirect).toBe(false)
  const authorizeUrl = new URL(signInBody.url)
  expect(authorizeUrl.origin).toBe('https://github.com')
  const state = authorizeUrl.searchParams.get('state')
  expect(state).toBeTruthy()
  return { state: state ?? '', cookies: extractCookies(signIn) }
}

/** Step 2 of the flow: simulates GitHub redirecting to the better-auth callback.
 * @param {App} app - the server under test.
 * @param {object} flow - the OAuth state, expected challenge, and cookies so far.
 * @returns {Promise<{ path: string; cookies: Record<string, string> }>} handoff path and merged cookies.
 */
async function completeGitHubCallback(
  app: App,
  flow: { state: string; challenge: string; cookies: Record<string, string> },
): Promise<{ path: string; cookies: Record<string, string> }> {
  const { state, challenge, cookies } = flow
  const callback = await callApp(app, {
    method: 'GET',
    path: `/api/auth/callback/github?code=${encodeURIComponent('mock-oauth-code')}&state=${encodeURIComponent(state)}`,
    cookies,
  })
  expect(callback.status).toBe(302)
  const location = new URL(callback.headers.get('location') ?? '')
  expect(location.pathname).toBe('/api/auth/desktop-handoff')
  expect(location.searchParams.get('challenge')).toBe(challenge)
  return {
    path: `${location.pathname}${location.search}`,
    cookies: { ...cookies, ...extractCookies(callback) },
  }
}

/** Asserts a handoff redirect targets the deep link; returns the code.
 * @param {string} location - the redirect Location header value.
 * @returns {string} the handoff code.
 */
function expectDeepLink(location: string): string {
  const deepLink = new URL(location)
  // Non-special schemes have origin "null" per WHATWG URL — assert parts.
  expect(deepLink.protocol).toBe('moko:')
  expect(deepLink.host).toBe('auth')
  expect(deepLink.pathname).toBe('/callback')
  const code = deepLink.searchParams.get('code')
  expect(code).toBeTruthy()
  return code ?? ''
}

/**
 * Drives the OAuth round trip up to the handoff mint: social sign-in URL
 * generation, simulated GitHub redirect to the better-auth callback, then the
 * desktop-handoff redirect carrying the single-use code.
 *
 * @param {App} app - the server under test.
 * @param {string} challenge - the app's PKCE challenge.
 * @returns {Promise<{ code: string; cookies: Record<string, string> }>} the deep-link code and session cookies.
 */
async function mintHandoffCode(
  app: App,
  challenge: string,
): Promise<{ code: string; cookies: Record<string, string> }> {
  const { state, cookies } = await startSocialSignIn(app, challenge)
  const handoffRequest = await completeGitHubCallback(app, { state, challenge, cookies })
  const handoff = await callApp(app, {
    method: 'GET',
    path: handoffRequest.path,
    cookies: handoffRequest.cookies,
  })
  expect(handoff.status).toBe(302)
  const code = expectDeepLink(handoff.headers.get('location') ?? '')
  return { code, cookies: handoffRequest.cookies }
}

/**
 * Exchanges a handoff code for the session token.
 *
 * @param {App} app - the server under test.
 * @param {string} code - the deep-link handoff code.
 * @param {string} verifier - the app's PKCE verifier.
 * @returns {Promise<Response>} the exchange response.
 */
function exchangeCode(app: App, code: string, verifier: string): Promise<Response> {
  return callApp(app, {
    method: 'POST',
    path: '/api/auth/desktop-exchange',
    body: { code, verifier },
  })
}

/** Full flow through exchange; returns the bearer token.
 * @param {App} app - the server under test.
 * @returns {Promise<string>} the bearer session token.
 */
async function signInAndExchange(app: App): Promise<string> {
  const { verifier, challenge } = await newChallenge()
  const { code } = await mintHandoffCode(app, challenge)
  const exchange = await exchangeCode(app, code, verifier)
  expect(exchange.status).toBe(200)
  // Test boundary: the exchange endpoint contract is `{ token: string }`.
  const body = (await exchange.json()) as { token: string }
  expect(body.token).toBeTruthy()
  return body.token
}

/** Calls the protected privateData procedure.
 * @param {App} app - the server under test.
 * @param {string | undefined} bearer - optional bearer token.
 * @returns {Promise<Response>} the procedure response.
 */
function callPrivateData(app: App, bearer?: string): Promise<Response> {
  return callApp(app, { method: 'POST', path: '/rpc/privateData', body: { json: {} }, bearer })
}

/** Signs out via the better-auth sign-out endpoint.
 * @param {App} app - the server under test.
 * @param {string} token - the bearer session token.
 * @returns {Promise<Response>} the sign-out response.
 */
function callSignOut(app: App, token: string): Promise<Response> {
  return callApp(app, { method: 'POST', path: '/api/auth/sign-out', bearer: token })
}

export { callPrivateData, callSignOut, exchangeCode, mintHandoffCode, signInAndExchange }
