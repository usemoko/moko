/**
 * Provider account auth for the desktop app (spec #21, ticket #25).
 *
 * The gui is a thin client of the sidecar's credential store: it can start
 * and cancel a login, read the signed-in provider accounts, and sign out.
 * Credentials never leave the sidecar — in particular there is no keychain
 * mirroring (the keychain holds only the moko auth token) and no credential
 * injection endpoint.
 */

export { cancelAgentLogin, startAgentLogin, submitAgentPaste } from './agent-auth-login'
export { restoreAgentSession, signOutAgent } from './agent-auth-session'
export {
  accountKey,
  accountLabel,
  agentUrl,
  getAgentAuthState,
  PROVIDER_LABELS,
  subscribeAgentAuth,
} from './agent-auth-state'
export type {
  AgentAuthState,
  AgentAuthStatus,
  ProviderAccount,
  ReLoginAccount,
} from './agent-auth-state'
