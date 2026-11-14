/**
 * Provider account auth for the desktop app (spec #21, tickets #25/#26).
 *
 * The gui is a thin client of the sidecar's credential store: it can start
 * and cancel a login, read the signed-in provider accounts, sign out, and
 * read/change the active model selection (the (provider, account, model)
 * triple the sidecar applies to the next chat turn, cataloged for the
 * picker through /auth/models). Credentials never leave the sidecar — in
 * particular there is no keychain mirroring (the keychain holds only the
 * moko auth token) and no credential injection endpoint.
 */

export {
  cancelAgentLogin,
  startAgentLogin,
  submitAgentLoginSelect,
  submitAgentPaste,
} from './agent-auth-login'
export { refreshAgentAuth, refreshAgentModels, refreshAgentProviders } from './agent-auth-refresh'
export { setActiveSelection } from './agent-auth-selection'
export { removeAgentAccount, restoreAgentSession, signOutAgent } from './agent-auth-session'
export {
  accountLabel,
  agentUrl,
  getAgentAuthState,
  PROVIDER_LABELS,
  subscribeAgentAuth,
} from './agent-auth-state'
export type {
  ActiveModelSelection,
  AddableProvider,
  AgentAuthState,
  AgentAuthStatus,
  ModelOption,
  ProviderAccount,
  ProviderModels,
  ReLoginAccount,
} from './agent-auth-state'
