import { applyKimiIdentity, decodeJwt } from '@moko/agent-auth'
import type { OAuthCredential } from '@moko/agent-auth'
import { describe, expect, it } from 'vite-plus/test'

import { kimiJwt } from './kimi-helpers'

/**
 * Kimi identity-hook unit tests against recorded token shapes (spec #21,
 * ticket #28): the vendored JWT claim decode behind
 * `account-id claim="user_id|sub"` and its graceful identity-less fallback
 * for opaque access tokens.
 */

/**
 * Builds an OAuth credential fixture with a sane default refresh token and
 * expiry, plus field overrides.
 *
 * @param {string} access - the access token to carry.
 * @param {Partial<OAuthCredential>} [overrides] - credential field overrides.
 * @returns {OAuthCredential} the credential fixture.
 */
function oauth(access: string, overrides: Partial<OAuthCredential> = {}): OAuthCredential {
  return {
    type: 'oauth',
    refresh: 'refresh-1',
    access,
    expires: Date.now() + 3_600_000,
    ...overrides,
  }
}

describe('decodeJwt', () => {
  it('decodes the payload claims of a jwt', () => {
    expect(decodeJwt<{ user_id: string }>(kimiJwt({ user_id: 'u-1' }))?.user_id).toBe('u-1')
  })

  it('returns undefined for opaque tokens', () => {
    expect(decodeJwt('opaque-access-token')).toBeUndefined()
  })

  it('returns undefined for malformed jwt input', () => {
    expect(decodeJwt('one-part')).toBeUndefined()
    expect(decodeJwt('two.parts')).toBeUndefined()
    expect(decodeJwt('not-base64.^^^.')).toBeUndefined()
  })
})

describe('applyKimiIdentity', () => {
  it('captures the account id from the user_id claim', () => {
    const credential = oauth(kimiJwt({ user_id: 'kimi-user-1' }))
    expect(applyKimiIdentity(credential).accountId).toBe('kimi-user-1')
  })

  it('falls back to the sub claim', () => {
    const credential = oauth(kimiJwt({ sub: 'kimi-sub-1' }))
    expect(applyKimiIdentity(credential).accountId).toBe('kimi-sub-1')
  })

  it('prefers user_id over sub', () => {
    const credential = oauth(kimiJwt({ user_id: 'kimi-user-1', sub: 'kimi-sub-1' }))
    expect(applyKimiIdentity(credential).accountId).toBe('kimi-user-1')
  })

  it('leaves opaque access tokens identity-less', () => {
    expect(applyKimiIdentity(oauth('opaque-access-token')).accountId).toBeUndefined()
  })

  it('never re-keys a stored account id', () => {
    const credential = oauth(kimiJwt({ user_id: 'jwt-user' }), { accountId: 'stored-user' })
    expect(applyKimiIdentity(credential).accountId).toBe('stored-user')
  })
})
