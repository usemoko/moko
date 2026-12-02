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

interface AuthCredentialStore {
  close: () => void
  listAuthCredentials: (provider?: string) => StoredAuthCredential[]
  listReLoginAccounts: () => ReLoginAccount[]
  upsertAuthCredential: (provider: string, credential: AuthCredential) => StoredAuthCredential[]
  replaceAuthCredentials: (
    provider: string,
    credentials: AuthCredential[],
  ) => StoredAuthCredential[]
  updateAuthCredential: (id: number, credential: AuthCredential) => StoredAuthCredential
  deleteAuthCredential: (id: number, disabledCause: string) => boolean
  logoutProvider: (provider: string) => void
  getActiveSelection: () => ActiveSelection | undefined
  setActiveSelection: (selection: ActiveSelection) => void
  clearActiveSelection: () => void
  markGroundingIneligible: (provider: string, accountKey: string) => void
  isGroundingIneligible: (provider: string, accountKey: string) => boolean
}

export type { AuthCredentialStore, ReLoginAccount }
