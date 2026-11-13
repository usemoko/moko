import { request } from './agent-auth-sidecar'
import { getAgentAuthState, setAgentAuthState } from './agent-auth-state'
import type { ActiveModelSelection } from './agent-auth-state'

/**
 * Active model selection changes (spec #21, ticket #26): the gui's write
 * path for the global (provider, account, model) triple. The sidecar owns
 * the selection — it validates the account and model, persists the triple,
 * and applies it to the next turn of any conversation; the gui only mirrors
 * the confirmed value into its state.
 */

/**
 * Sets the active model selection through the sidecar and mirrors the
 * confirmed triple into the auth state on success.
 *
 * @param {ActiveModelSelection} selection - the (provider, account, model)
 *   triple; `account` is the account's public key from /auth/status.
 * @returns {Promise<void>}
 */
async function setActiveSelection(selection: ActiveModelSelection): Promise<void> {
  await request('/auth/selection', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(selection),
  })
  setAgentAuthState({ ...getAgentAuthState(), selection })
}

export { setActiveSelection }
