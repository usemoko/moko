/**
 * Store contract for the multi-account credential store (spec #21).
 *
 * Skimmed from oh-my-pi `packages/ai/src/auth/store.ts` (MIT): the persisted
 * credential-row contract and its transactional writes, trimmed of cache,
 * blocks, refresh leases, usage tables, and broker-mirror machinery. The
 * active-selection get/set pair is a moko addition (upstream has no
 * active-model concept in the store). Grounding-block flags (#97) are
 * account-owned durable settings, not soft-delete of the credential.
 */

import type { ReLoginAccount } from './credential/re-login.js'
import type { ActiveSelection, AuthCredential, StoredAuthCredential } from './types.js'

/** Persisted credential rows and their transactional writes. */
interface AuthCredentialStore {
  /** Close the underlying database handle. */
  close: () => void
  /** Active (not soft-disabled) rows, optionally filtered by provider. */
  listAuthCredentials: (provider?: string) => StoredAuthCredential[]
  /** Accounts with a persisted definitive OAuth refresh failure, without secrets. */
  listReLoginAccounts: () => ReLoginAccount[]
  /**
   * Upsert a credential in one transaction: a matching active row is updated
   * in place, extra matches are soft-disabled, otherwise a new row is
   * inserted. A successful OAuth upsert also hard-deletes definitive
   * re-login rows for the same public identity. Returns the provider's full
   * active row list.
   */
  upsertAuthCredential: (provider: string, credential: AuthCredential) => StoredAuthCredential[]
  /**
   * Transactional replace-all for a provider (API-key login): unmatched
   * existing rows are soft-disabled. Returns the provider's active rows.
   */
  replaceAuthCredentials: (
    provider: string,
    credentials: AuthCredential[],
  ) => StoredAuthCredential[]
  /** Update one row in place; throws when the row is missing or disabled. */
  updateAuthCredential: (id: number, credential: AuthCredential) => StoredAuthCredential
  /**
   * Soft-delete one active row; returns false when already absent/disabled
   * (a concurrent logout wins — the cause is not overwritten).
   */
  deleteAuthCredential: (id: number, disabledCause: string) => boolean
  /** Delete a provider's credentials and re-login prompts on sign-out. */
  logoutProvider: (provider: string) => void
  /** The persisted active model selection, if one has been set. */
  getActiveSelection: () => ActiveSelection | undefined
  /** Persist the active model selection. */
  setActiveSelection: (selection: ActiveSelection) => void
  /** Remove the persisted active model selection (no usable account left). */
  clearActiveSelection: () => void
  /**
   * Mark one public account key unable to receive Project-source excerpts
   * after terminal SIWC subscription-sharing rejection. Durable across
   * reopen. Does not disable chat, login, or selection.
   *
   * @param {string} provider - provider id.
   * @param {string} accountKey - public account key.
   * @returns {void}
   */
  markGroundingIneligible: (provider: string, accountKey: string) => void
  /**
   * Whether the account is durably blocked from Project-source excerpts.
   *
   * @param {string} provider - provider id.
   * @param {string} accountKey - public account key.
   * @returns {boolean} true when blocked.
   */
  isGroundingIneligible: (provider: string, accountKey: string) => boolean
}

export type { AuthCredentialStore, ReLoginAccount }
