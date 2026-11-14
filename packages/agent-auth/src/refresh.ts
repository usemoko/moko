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

/**
 * Provider refresh dispatch seam (in moko: pi-ai's per-provider refresh).
 * Receives the full stored row so the dispatch can target the credential's
 * own provider.
 */
type OAuthRefreshFn = (row: StoredAuthCredential, signal: AbortSignal) => Promise<OAuthCredential>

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
 * (`invalid_grant: "Refresh token expired"`). Some providers, including
 * pi-ai's Kimi flow, expose only the expiration description and omit the
 * OAuth error code.
 *
 * @param {unknown} error - the thrown refresh error.
 * @returns {boolean} true for definitive grant-expiry failures.
 */
function isDefinitiveOAuthFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /invalid_grant|refresh token expired/iu.test(message)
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
 *
 * @param {OAuthCredential} stored - the stored credential row payload.
 * @param {OAuthCredential} refreshed - the freshly refreshed credential.
 * @returns {OAuthCredential} the merged credential.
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
  refreshIfNeeded(
    row: StoredAuthCredential,
    options?: RefreshOptions,
  ): Promise<StoredAuthCredential> {
    if (!isOAuthCredential(row.credential)) {
      return Promise.resolve(row)
    }
    const expires = oauthExpiryMs(row.credential)
    const rejected =
      options?.rejectedAccess !== undefined && options.rejectedAccess === row.credential.access
    if (!rejected && expires > Date.now() + OAUTH_REFRESH_SKEW_MS) {
      return Promise.resolve(row)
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
    if (inFlight !== undefined) {
      return inFlight
    }
    const refresh = this.#refreshRow(id, options)
    this.#inFlight.set(id, refresh)
    // The shadow promise only clears the single-flight slot; the
    // caller-facing promise stays `refresh`, so this cannot surface an
    // unhandled rejection.
    void this.#settleInFlight(id, refresh)
    return refresh
  }

  async #settleInFlight(id: number, refresh: Promise<StoredAuthCredential>): Promise<void> {
    try {
      await refresh
    } catch {
      // Swallowed: the rejection is delivered to callers via `refresh`.
    } finally {
      this.#inFlight.delete(id)
    }
  }

  async #refreshRow(id: number, options?: RefreshOptions): Promise<StoredAuthCredential> {
    const { row, credential } = this.#requireOAuthRow(id)
    const signal = withTimeout(options?.signal, DEFAULT_OAUTH_REFRESH_TIMEOUT_MS)
    try {
      const refreshed = await this.#refresh(row, signal)
      const merged = mergeRefreshedCredential(credential, refreshed)
      return this.#store.updateAuthCredential(id, merged)
    } catch (error) {
      this.#disableDefinitively(id, row, error)
      throw error
    }
  }

  /**
   * The active OAuth row for a credential id, with its credential narrowed.
   *
   * @param {number} id - the credential row id.
   * @returns {{ row: StoredAuthCredential; credential: OAuthCredential }} the active OAuth row.
   */
  #requireOAuthRow(id: number): { row: StoredAuthCredential; credential: OAuthCredential } {
    const row = this.#store.listAuthCredentials().find((candidate) => candidate.id === id)
    if (row !== undefined && isOAuthCredential(row.credential)) {
      return { row, credential: row.credential }
    }
    throw new Error(`No active OAuth credential row ${id}`)
  }

  /**
   * Soft-disables the row and notifies the listener on a definitive OAuth
   * failure (the grant family is dead until a fresh interactive login).
   *
   * @param {number} id - the credential row id.
   * @param {StoredAuthCredential} row - the row being refreshed.
   * @param {unknown} error - the thrown refresh error.
   * @returns {void}
   */
  #disableDefinitively(id: number, row: StoredAuthCredential, error: unknown): void {
    if (isDefinitiveOAuthFailure(error)) {
      const cause = `oauth refresh failed: ${error instanceof Error ? error.message : String(error)}`
      this.#store.deleteAuthCredential(id, cause)
      this.#onDefinitiveFailure?.(row, cause)
    }
  }
}

export { OAuthRefresher, OAUTH_REFRESH_SKEW_MS, mergeRefreshedCredential }
export type { DefinitiveFailureListener, OAuthRefreshFn, RefreshOptions }
