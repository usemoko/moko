import type { OAuthCredential } from '@moko/agent-auth'

/**
 * Shared fixtures for the identity-hook unit tests (anthropic + codex
 * suites): a fully-formed OAuth credential with per-test overrides.
 */

/**
 * A fully-formed OAuth credential fixture with per-test overrides.
 *
 * @param {Partial<OAuthCredential>} [overrides] - claim overrides.
 * @returns {OAuthCredential} the credential.
 */
function oauth(overrides: Partial<OAuthCredential> = {}): OAuthCredential {
  return {
    type: 'oauth',
    refresh: 'refresh-1',
    access: 'access-1',
    expires: Date.now() + 3_600_000,
    ...overrides,
  }
}

export { oauth }
