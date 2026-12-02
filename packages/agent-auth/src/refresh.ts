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

import { RELOGIN_DISABLED_CAUSE } from './credential/re-login.js'
import type { AuthCredentialStore } from './store.js'
import type { OAuthCredential, StoredAuthCredential } from './types.js'

const OAUTH_REFRESH_SKEW_MS = 5 * 60_000
const DEFAULT_OAUTH_REFRESH_TIMEOUT_MS = 10_000

type OAuthRefreshFn = (row: StoredAuthCredential, signal: AbortSignal) => Promise<OAuthCredential>

interface OAuthRefresherOptions {
  store: AuthCredentialStore
  refresh: OAuthRefreshFn
}

interface RefreshOptions {
  signal?: AbortSignal
  rejectedAccess?: string
}

function isOAuthCredential(value: unknown): value is OAuthCredential {
  if (typeof value !== 'object' || value === null || !('type' in value) || !('access' in value)) {
    return false
  }
  return value.type === 'oauth' && typeof value.access === 'string'
}

function isDefinitiveOAuthFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /invalid_grant|refresh token expired/iu.test(message)
}

function oauthExpiryMs(credential: OAuthCredential): number {
  return typeof credential.expires === 'number' ? credential.expires : 0
}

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

class OAuthRefresher {
  readonly #store: AuthCredentialStore
  readonly #refresh: OAuthRefreshFn
  readonly #inFlight = new Map<number, Promise<StoredAuthCredential>>()

  constructor(options: OAuthRefresherOptions) {
    this.#store = options.store
    this.#refresh = options.refresh
  }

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

  refreshById(id: number, options?: RefreshOptions): Promise<StoredAuthCredential> {
    const inFlight = this.#inFlight.get(id)
    if (inFlight !== undefined) {
      return inFlight
    }
    const refresh = this.#refreshRow(id, options)
    this.#inFlight.set(id, refresh)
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
      this.#disableDefinitively(id, error)
      throw error
    }
  }

  #requireOAuthRow(id: number): { row: StoredAuthCredential; credential: OAuthCredential } {
    const row = this.#store.listAuthCredentials().find((candidate) => candidate.id === id)
    if (row !== undefined && isOAuthCredential(row.credential)) {
      return { row, credential: row.credential }
    }
    throw new Error(`No active OAuth credential row ${id}`)
  }

  #disableDefinitively(id: number, error: unknown): void {
    if (isDefinitiveOAuthFailure(error)) {
      this.#store.deleteAuthCredential(id, RELOGIN_DISABLED_CAUSE)
    }
  }
}

export { OAuthRefresher, OAUTH_REFRESH_SKEW_MS, mergeRefreshedCredential }
export type { OAuthRefreshFn, RefreshOptions }
