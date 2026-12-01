/**
 * Kimi fingerprint headers for auth and API requests (spec #21, ticket #28;
 * boundary narrowed by ticket #78).
 *
 * Skimmed from oh-my-pi `packages/ai/src/registry/oauth/kimi.ts` (MIT): the
 * persisted per-install device id and the KimiCLI-compatible `X-Msh-*`
 * header block. Upstream applies the headers through its KDL flow engine;
 * pi-ai's Kimi flow has no header seam at all (and its provider-level
 * `headers` field is not merged onto requests in pi-ai 1.5.2), so moko
 * injects the headers with a global fetch wrapper installed by the sidecar
 * session. The wrapper only touches `auth.kimi.com` and `api.kimi.com`
 * requests — every other URL delegates byte-for-byte to the fetch it found
 * at install time — and header construction is best-effort by contract: an
 * unreadable or unwritable device-id file degrades to a per-process
 * ephemeral id, never to a thrown error.
 *
 * The boundary is credential-classed: Kimi's documented third-party route
 * requires the tool's real identity, so a request to `api.kimi.com` whose
 * bearer token matches a stored Kimi For Coding API key goes out with no
 * `X-Msh-*` headers and always under moko's own `User-Agent: Moko/…` —
 * neither a KimiCLI User-Agent nor the underlying library's `pi/…`
 * identity (which pi-ai does supply) goes out on a key request (ticket
 * #82). OAuth traffic — the device/refresh flow on `auth.kimi.com` and
 * `api.kimi.com` requests bearing a stored OAuth access token — keeps the
 * full fingerprint. Classification correlates each request's bearer token
 * with the credentials actually in the registered stores, never a key
 * prefix or mutable per-turn state, so concurrent sessions and accounts
 * classify independently; unknown bearers keep the legacy fingerprint
 * treatment so OAuth behavior is never weakened.
 *
 * Deviation from upstream, for testability: the header block is cached per
 * device-id path (upstream memoizes once per process). Each credential
 * store directory — the unit tests pin the store to a temp dir through
 * `MOKO_CREDENTIAL_STORE_PATH` — owns its own device id, so a process that
 * serves several stores (the test suite) resolves headers per store.
 */

import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { arch, hostname, platform, release, version } from 'node:os'
import { dirname, join } from 'node:path'

import { credentialStorePath } from '../sqlite/credential-store.js'
import type { AuthCredentialStore } from '../store.js'
import type { StoredAuthCredential } from '../types.js'

/**
 * moko's KimiCLI-compatible client version, sent as the `KimiCLI/<version>`
 * User-Agent and the `X-Msh-Version` header (upstream sends its package
 * version; moko's agent-auth package carries no version field).
 */
const KIMI_CLI_VERSION = '0.1.0'

/**
 * The User-Agent sent on every Kimi API-key request: moko's own identity,
 * unconditionally (ticket #82 asks for Moko's identity, not the underlying
 * library's, so pi-ai's truthful `pi/<version> (…)` is replaced too).
 * Matches the desktop app's version; moko's packages carry no version
 * field.
 */
const MOKO_USER_AGENT = 'Moko/0.1.0'

/** The provider id whose stored credentials classify Kimi API requests. */
const KIMI_PROVIDER_ID = 'kimi-coding'

/** The API host whose requests are classified by credential type. */
const KIMI_API_HOST = 'api.kimi.com'

/** File holding the per-install Kimi device id, next to the credential DB. */
const DEVICE_ID_FILENAME = 'kimi-device-id'

/** Hosts whose requests may carry the fingerprint headers. */
const KIMI_FINGERPRINT_HOSTS: Record<string, true> = {
  'auth.kimi.com': true,
  'api.kimi.com': true,
}

/** Marker proving globalThis.fetch already carries the fingerprint wrapper. */
const FINGERPRINT_FETCH_MARKER = Symbol.for('@moko/agent-auth:kimi-fingerprint-fetch')

/** The frozen Kimi header block, cached per device-id path. */
const headerCache = new Map<string, Readonly<Record<string, string>>>()

/**
 * The credential stores consulted to classify Kimi API requests by
 * credential type. One is registered per session at install time; lookups
 * tolerate closed stores, so test-lifecycle handles linger harmlessly.
 */
const classificationStores = new Set<AuthCredentialStore>()

/**
 * Strips characters outside printable ASCII and falls back when nothing
 * printable remains (vendored `sanitizeHeaderValue`).
 *
 * @param {string} value - the raw header value.
 * @param {string} [fallback] - the fallback when sanitizing empties the value.
 * @returns {string} the sanitized value.
 */
function sanitizeHeaderValue(value: string, fallback = 'unknown'): string {
  const sanitized = value.replaceAll(/[^\u0020-\u007E]/gu, '').trim()
  return sanitized || fallback
}

/**
 * The `X-Msh-Device-Model` value: a KimiCLI-style "macOS|Windows|Linux …"
 * label from the OS platform (vendored `getDeviceModel`).
 *
 * @returns {string} the device model label.
 */
function getDeviceModel(): string {
  const system = platform()
  let label: string = system
  if (system === 'darwin') {
    label = 'macOS'
  } else if (system === 'win32') {
    label = 'Windows'
  } else if (system === 'linux') {
    label = 'Linux'
  }
  return [label, release(), arch()].filter(Boolean).join(' ').trim()
}

/**
 * The per-install device id, persisted next to the credential store with
 * owner-only permissions. Best-effort: an unreadable file regenerates, an
 * unwritable dir yields a per-process ephemeral id (vendored persistence
 * contract — header construction must never fail).
 *
 * @param {string} deviceIdPath - the persistence file path.
 * @returns {string} the 32-hex device id.
 */
function loadOrCreateDeviceId(deviceIdPath: string): string {
  try {
    const existing = readFileSync(deviceIdPath, 'utf8').trim()
    if (existing) {
      return existing
    }
  } catch {
    // Unreadable device-id file: regenerate below.
  }
  const deviceId = randomUUID().replaceAll('-', '')
  try {
    mkdirSync(dirname(deviceIdPath), { recursive: true })
    writeFileSync(deviceIdPath, `${deviceId}\n`, { mode: 0o600 })
  } catch {
    // Persist failure → ephemeral id for this process.
  }
  return deviceId
}

/**
 * The lazily resolved, frozen Kimi header block for the current credential
 * store (vendored `getKimiCommonHeaders`, cached per device-id path so each
 * store directory owns a stable id). Resolution touches the filesystem on
 * first use only.
 *
 * @returns {Readonly<Record<string, string>>} the KimiCLI-compatible headers.
 */
function getKimiCommonHeaders(): Readonly<Record<string, string>> {
  const deviceIdPath = join(dirname(credentialStorePath()), DEVICE_ID_FILENAME)
  let headers = headerCache.get(deviceIdPath)
  if (headers === undefined) {
    headers = Object.freeze({
      'User-Agent': `KimiCLI/${KIMI_CLI_VERSION}`,
      'X-Msh-Platform': 'kimi_cli',
      'X-Msh-Version': KIMI_CLI_VERSION,
      'X-Msh-Device-Name': sanitizeHeaderValue(hostname()),
      'X-Msh-Device-Model': sanitizeHeaderValue(getDeviceModel()),
      'X-Msh-Os-Version': sanitizeHeaderValue(version()),
      'X-Msh-Device-Id': sanitizeHeaderValue(loadOrCreateDeviceId(deviceIdPath)),
    })
    headerCache.set(deviceIdPath, headers)
  }
  return headers
}

/**
 * The Kimi fingerprint host the request targets, if any.
 *
 * @param {Parameters<typeof fetch>[0]} input - the fetch input.
 * @returns {string | undefined} the hostname for auth.kimi.com /
 *   api.kimi.com requests, else undefined.
 */
function kimiFingerprintHost(input: Parameters<typeof fetch>[0]): string | undefined {
  try {
    const { hostname } = new URL(requestUrl(input))
    return KIMI_FINGERPRINT_HOSTS[hostname] === true ? hostname : undefined
  } catch {
    return undefined
  }
}

/**
 * The request URL as a string, for string / URL / Request inputs.
 *
 * @param {Parameters<typeof fetch>[0]} input - the fetch input.
 * @returns {string} the request URL.
 */
function requestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') {
    return input
  }
  if (input instanceof URL) {
    return input.href
  }
  return input.url
}

/**
 * Returns the init with the fingerprint headers merged in (overriding any
 * same-named defaults — the fingerprint is the point of the request).
 *
 * @param {RequestInit} [init] - the original fetch init.
 * @returns {RequestInit | undefined} the merged init.
 */
function withFingerprintHeaders(init?: RequestInit): RequestInit | undefined {
  const headers = new Headers(init?.headers)
  for (const [name, value] of Object.entries(getKimiCommonHeaders())) {
    headers.set(name, value)
  }
  return { ...init, headers }
}

/**
 * The bearer token a request carries, when its init has an Authorization
 * header.
 *
 * @param {RequestInit} [init] - the fetch init.
 * @returns {string | undefined} the bearer token, if any.
 */
function bearerToken(init?: RequestInit): string | undefined {
  const authorization = new Headers(init?.headers).get('authorization')
  const matched = authorization === null ? null : /^Bearer\s+(?<token>.+)$/iu.exec(authorization)
  return matched?.groups?.token
}

/**
 * Whether the request authenticates with a stored Kimi For Coding API key.
 * The bearer token is correlated per request against the registered
 * credential stores — the credentials actually stored — never a key-prefix
 * guess or mutable per-turn state, so concurrent sessions and accounts
 * classify independently. Unknown bearers (and bearer-less requests)
 * classify as non-key, keeping the legacy fingerprint treatment so OAuth
 * behavior is never weakened.
 *
 * @param {RequestInit} [init] - the fetch init.
 * @returns {boolean} true when the bearer matches a stored API key.
 */
function isKimiApiKeyRequest(init?: RequestInit): boolean {
  const token = bearerToken(init)
  if (token === undefined) {
    return false
  }
  for (const store of classificationStores) {
    let rows: StoredAuthCredential[]
    try {
      rows = store.listAuthCredentials(KIMI_PROVIDER_ID)
    } catch {
      continue // A closed store (test lifecycle) holds no evidence.
    }
    for (const row of rows) {
      if (row.credential.type === 'api_key' && row.credential.key === token) {
        return true
      }
      if (row.credential.type === 'oauth' && row.credential.access === token) {
        return false
      }
    }
  }
  return false
}

/**
 * Returns the init for an API-key request under Kimi's documented
 * third-party route (the tool's real identity): every `X-Msh-*`
 * fingerprint header is dropped and the User-Agent is always moko's own —
 * neither a KimiCLI User-Agent nor the underlying library's
 * `pi/<version>` identity goes out on a key request.
 *
 * @param {RequestInit} [init] - the original fetch init.
 * @returns {RequestInit} the de-fingerprinted init.
 */
function withKeyRequestIdentity(init?: RequestInit): RequestInit {
  const headers = new Headers(init?.headers)
  for (const name of [...headers.keys()]) {
    if (name.startsWith('x-msh-')) {
      headers.delete(name)
    }
  }
  headers.set('user-agent', MOKO_USER_AGENT)
  return { ...init, headers }
}

/** Options for {@link installKimiFingerprintFetch}. */
interface KimiFingerprintFetchOptions {
  /**
   * The session's credential store, consulted per request to tell Kimi For
   * Coding API-key traffic (truthful identity, no spoofed headers) from
   * OAuth traffic (the KimiCLI-compatible fingerprint).
   */
  credentialStore?: AuthCredentialStore
}

/**
 * Installs the Kimi fingerprint fetch wrapper on `globalThis.fetch`:
 * idempotent (a marker guards against double-wrapping when several session
 * instances are created in one process, while every session's credential
 * store still registers for classification), delegating to the fetch
 * captured at install time. Requests to non-Kimi hosts, and `Request`-object
 * inputs (whose headers are immutable), pass through untouched. OAuth
 * traffic gets the fingerprint headers; an `api.kimi.com` request bearing a
 * stored API key gets the de-fingerprinted identity instead. Test suites
 * that re-stub `fetch` per test get a fresh wrapper with the next session
 * created after the stub.
 *
 * @param {KimiFingerprintFetchOptions} [options] - the session's credential
 *   store for per-request credential classification.
 * @returns {void}
 */
function installKimiFingerprintFetch(options?: KimiFingerprintFetchOptions): void {
  if (options?.credentialStore !== undefined) {
    classificationStores.add(options.credentialStore)
  }
  const current = globalThis.fetch as typeof globalThis.fetch & {
    [FINGERPRINT_FETCH_MARKER]?: true
  }
  if (current[FINGERPRINT_FETCH_MARKER] === true) {
    return
  }
  const wrapped = ((input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> => {
    if (typeof input !== 'string' && !(input instanceof URL)) {
      return current(input, init)
    }
    const host = kimiFingerprintHost(input)
    if (host === undefined) {
      return current(input, init)
    }
    if (host === KIMI_API_HOST && isKimiApiKeyRequest(init)) {
      return current(input, withKeyRequestIdentity(init))
    }
    return current(input, withFingerprintHeaders(init))
  }) as typeof globalThis.fetch & { [FINGERPRINT_FETCH_MARKER]?: true }
  wrapped[FINGERPRINT_FETCH_MARKER] = true
  globalThis.fetch = wrapped
}

export {
  DEVICE_ID_FILENAME,
  getKimiCommonHeaders,
  installKimiFingerprintFetch,
  KIMI_CLI_VERSION,
  sanitizeHeaderValue,
}
