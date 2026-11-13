/**
 * Generic OAuth refresh engine for the credential store (spec #21).
 *
 * Skimmed from oh-my-pi `packages/ai/src/auth/refresh.ts` (MIT): the
 * skew/single-flight/merge core, trimmed of the fleet machinery (refresh
 * leases, remint cooldown, stalled-owner recovery, broker override/sentinel
 * paths, and pool coupling). The shape collapses upstream's
 * refreshStored/exchangeLeased/drainRefreshes into: single-flight → refresh
 * when expired → provider refresh → merge → store update → persist.
 */

import type { AuthCredentialStore } from './store.js'
import type { OAuthCredential, OAuthRefreshReason, StoredAuthCredential } from './types.js'

/** Refresh when `expires <= now + 60s`; early refresh shifts rotation cadence <4%. */
const OAUTH_REFRESH_SKEW_MS = 60_000
/** Provider refresh timeout, raced against the caller's AbortSignal. */
const DEFAULT_OAUTH_REFRESH_TIMEOUT_MS = 10_000

/** Provider refresh dispatch seam (in moko: pi-ai's per-provider refresh). */
type OAuthRefreshFn = (credential: OAuthCredential, signal: AbortSignal) => Promise<OAuthCredential>

/**
 * Called once per stored credential when a refresh definitively fails (e.g.
 * `invalid_grant`): the row is soft-disabled with the cause so the status
 * surface can report a re-login state.
 */
type DefinitiveFailureListener = (row: StoredAuthCredential, cause: string) => void

interface OAuthRefresherOptions {
  store: AuthCredentialStore
  refresh: OAuthRefreshFn
  onDefinitiveFailure?: DefinitiveFailureListener
}

interface RefreshOptions {
  signal?: AbortSignal
  /** The access token a provider rejected with 401 (forces a re-check). */
  rejectedAccess?: string
  reason?: OAuthRefreshReason
}

function isOAuthCredential(value: unknown): value is OAuthCredential {
  if (typeof value !== 'object' || value === null || !('type' in value) || !('access' in value)) {
    return false
  }
  return value.type === 'oauth' && typeof value.access === 'string'
}

/**
 * Definitive OAuth failures: the refresh (and usually the whole grant
 * family) is dead and only a fresh interactive login recovers the account
 * (`invalid_grant: "Refresh token expired"` at the Anthropic grant TTL).
 */
function isDefinitiveOAuthFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return message.includes('invalid_grant')
}

function oauthExpiryMs(credential: OAuthCredential): number {
  return typeof credential.expires === 'number' ? credential.expires : 0
}

/**
 * Merges a refreshed credential over the stored one: refreshed
 * access/refresh/expires win; identity (account/email/org) falls back to
 * stored, and the org scope carries over only from the stored row — a
 * refresh never re-keys identity (upstream `mergeRefreshedCredential` /
 * `mergeRefreshedOrganizationScope`, trimmed).
 */
function mergeRefreshedCredential(
  stored: OAuthCredential,
  refreshed: OAuthCredential,
): OAuthCredential {
  return {
    ...stored,
    ...refreshed,
    accountId: refreshed.accountId ?? stored.accountId,
    email: refreshed.email ?? stored.email,
    projectId: refreshed.projectId ?? stored.projectId,
    orgId: refreshed.orgId ?? stored.orgId,
    orgName: refreshed.orgName ?? stored.orgName,
    type: 'oauth',
  }
}

function withTimeout(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const timeout = AbortSignal.timeout(ms)
  if (!signal) {
    return timeout
  }
  const linked = AbortSignal.any([signal, timeout])
  return linked
}

/**
 * Single-process OAuth refresher over the credential store.
 */
class OAuthRefresher {
  readonly #store: AuthCredentialStore
  readonly #refresh: OAuthRefreshFn
  readonly #onDefinitiveFailure: DefinitiveFailureListener | undefined
  readonly #inFlight = new Map<number, Promise<StoredAuthCredential>>()

  constructor(options: OAuthRefresherOptions) {
    this.#store = options.store
    this.#refresh = options.refresh
    this.#onDefinitiveFailure = options.onDefinitiveFailure
  }

  /**
   * Returns the credential unchanged while it outlives the refresh skew;
   * otherwise refreshes it (single-flight per row id) and persists the
   * merged result. A definitive failure soft-disables the row and rethrows.
   *
   * @param {StoredAuthCredential} row - the stored credential row.
   * @param {RefreshOptions} [options] - signal / rejected access token / reason.
   * @returns {Promise<StoredAuthCredential>} the usable row.
   */
  async refreshIfNeeded(
    row: StoredAuthCredential,
    options?: RefreshOptions,
  ): Promise<StoredAuthCredential> {
    if (!isOAuthCredential(row.credential)) {
      return row
    }
    const expires = oauthExpiryMs(row.credential)
    const rejected =
      options?.rejectedAccess !== undefined && options.rejectedAccess === row.credential.access
    if (!rejected && expires > Date.now() + OAUTH_REFRESH_SKEW_MS) {
      return row
    }
    return this.refreshById(row.id, options)
  }

  /**
   * Refreshes one credential row regardless of expiry, with single-flight
   * per row id: concurrent callers (and providers that rotate refresh
   * tokens) join the same in-flight refresh.
   *
   * @param {number} id - the credential row id.
   * @param {RefreshOptions} [options] - signal / rejected access token / reason.
   * @returns {Promise<StoredAuthCredential>} the refreshed row.
   */
  refreshById(id: number, options?: RefreshOptions): Promise<StoredAuthCredential> {
    const inFlight = this.#inFlight.get(id)
    if (inFlight) {
      return inFlight
    }
    const refresh = this.#refreshRow(id, options)
    this.#inFlight.set(id, refresh)
    // The cleanup handlers never rethrow, so this derived promise cannot
    // surface an unhandled rejection.
    refresh.then(
      () => this.#inFlight.delete(id),
      () => this.#inFlight.delete(id),
    )
    return refresh
  }

  async #refreshRow(id: number, options?: RefreshOptions): Promise<StoredAuthCredential> {
    const rows = this.#store.listAuthCredentials()
    const row = rows.find((candidate) => candidate.id === id)
    if (!row || !isOAuthCredential(row.credential)) {
      throw new Error(`No active OAuth credential row ${id}`)
    }
    const signal = withTimeout(options?.signal, DEFAULT_OAUTH_REFRESH_TIMEOUT_MS)
    try {
      const refreshed = await this.#refresh(row.credential, signal)
      const merged = mergeRefreshedCredential(row.credential, refreshed)
      return this.#store.updateAuthCredential(id, merged)
    } catch (error) {
      if (isDefinitiveOAuthFailure(error)) {
        const cause = `oauth refresh failed: ${error instanceof Error ? error.message : String(error)}`
        this.#store.deleteAuthCredential(id, cause)
        this.#onDefinitiveFailure?.(row, cause)
      }
      throw error
    }
  }
}

export { OAuthRefresher, OAUTH_REFRESH_SKEW_MS, mergeRefreshedCredential }
export type { DefinitiveFailureListener, OAuthRefreshFn, RefreshOptions }
