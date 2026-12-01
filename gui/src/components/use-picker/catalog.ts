import { useEffect } from 'react'

import { getAgentAuthState, refreshAgentModels, subscribeAgentAuth } from '../../lib/agent-auth'

/**
 * Picker catalog refresh (spec #21, tickets #26/#100): the catalog from
 * /auth/models follows the signed-in account set, so it refetches whenever
 * the account set changes (login, removal) — and once on mount. Best-effort:
 * an unreachable sidecar leaves the previous catalog standing. Account-scoped
 * OAuth entries (Sign in with ChatGPT) are resolved by the selection helpers
 * beside provider-wide static rows.
 */

/**
 * The account keys, joined: a stable "account set changed" signal.
 * @returns {string} The account keys joined by newlines.
 */
function accountSetKeys(): string {
  return getAgentAuthState()
    .accounts.map((account) => account.key)
    .join('\n')
}

/**
 * Fetches the catalog on mount, then again on every account-set change.
 * Subscribing directly (rather than keying an effect off a render-time
 * snapshot) refetches exactly on changes, not on unrelated re-renders.
 */
function usePickerCatalog(): void {
  useEffect(() => {
    let lastKeys = accountSetKeys()
    void refreshAgentModels()
    return subscribeAgentAuth(() => {
      const keys = accountSetKeys()
      if (keys === lastKeys) {
        return
      }
      lastKeys = keys
      void refreshAgentModels()
    })
  }, [])
}

export { usePickerCatalog }
