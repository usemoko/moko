/**
 * Claude credential custody for the desktop app (spec #18).
 *
 * The Claude OAuth credential lives in two places only:
 * - the OS keychain, under `claude-oauth`, via the shell's generalized
 *   keychain commands (never localStorage, never a file — in particular
 *   never pi's auth.json, which the sidecar is architecturally unable to
 *   write);
 * - the sidecar's memory, injected on startup via POST /auth/session.
 *
 * Rotation forwarding: pi has no rotation event, so the sidecar observes
 * every credential write through its custom CredentialStore.modify hook and
 * forwards it on `GET /auth/rotations` (SSE: `credential` / `deleted`). The
 * session module subscribes to that stream and mirrors every event into the
 * keychain, so refresh-token rotations survive across restarts. The login
 * stream's terminal `done` event carries the credential too and is written to
 * the keychain directly.
 */

export { readClaudeCredential } from './claude-auth-keychain'
export { cancelClaudeLogin, startClaudeLogin, submitClaudePaste } from './claude-auth-login'
export { restoreClaudeSession, signOutClaude } from './claude-auth-session'
export {
  agentUrl,
  CLAUDE_KEYCHAIN_KEY,
  getClaudeAuthState,
  subscribeClaudeAuth,
} from './claude-auth-state'
export type { ClaudeLoginHandlers } from './claude-auth-login'
export type { ClaudeAuthState, ClaudeCredential } from './claude-auth-state'
