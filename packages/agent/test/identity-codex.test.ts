import {
  applyCodexIdentity,
  decodeCodexJwt,
  extractCodexIdentity,
  resolveCredentialIdentityKey,
} from '@moko/agent-auth'
import { describe, expect, it } from 'vite-plus/test'

import { oauth } from './identity/helpers'

/**
 * Codex identity-hook unit tests: the unsigned-JWT decode/extract of the
 * auth.openai.com access token and the apply-hook semantics (workspace-as-org
 * at login, pi-extracted/stored identity wins, refresh never rewrites scope).
 */

/**
 * Base64url-encodes one unsigned JWT segment (the decode never verifies).
 *
 * @param {Record<string, unknown>} value - the segment claims.
 * @returns {string} the base64url segment.
 */
function jwtSegment(value: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

/**
 * Builds an unsigned JWT fixture: base64url header.payload.signature
 * segments, no signature material (the decode never verifies).
 *
 * @param {Record<string, unknown>} payload - the JWT payload claims.
 * @returns {string} the JWT string.
 */
function unsignedJwt(payload: Record<string, unknown>): string {
  return `${jwtSegment({ alg: 'none', typ: 'JWT' })}.${jwtSegment(payload)}.`
}

// A Codex access-token JWT as auth.openai.com issues it: the ChatGPT
// workspace/plan claims plus the profile email (padded, mixed case).
const CODEX_JWT = unsignedJwt({
  exp: 1_800_000_000,
  'https://api.openai.com/auth': {
    chatgpt_account_id: 'chatgpt-acc-1',
    chatgpt_plan_type: 'Plus',
  },
  'https://api.openai.com/profile': { email: ' Ada@Example.com ' },
})

describe('decodeCodexJwt', () => {
  it('decodes the payload segment without verifying the signature', () => {
    const payload = decodeCodexJwt(CODEX_JWT)
    expect(payload?.['https://api.openai.com/auth']).toEqual({
      chatgpt_account_id: 'chatgpt-acc-1',
      chatgpt_plan_type: 'Plus',
    })
  })

  it('returns undefined for malformed tokens', () => {
    expect(decodeCodexJwt('not-a-jwt')).toBeUndefined()
    expect(decodeCodexJwt('a.b')).toBeUndefined()
    expect(decodeCodexJwt(unsignedJwt({ exp: 1 }).replaceAll('.', ''))).toBeUndefined()
  })
})

describe('extractCodexIdentity', () => {
  it('extracts the workspace id, the trimmed lower-cased email, and the lower-cased plan', () => {
    expect(extractCodexIdentity(CODEX_JWT)).toEqual({
      accountId: 'chatgpt-acc-1',
      email: 'ada@example.com',
      planType: 'plus',
    })
  })

  it('yields an empty slice when the token carries no claims or is undecodable', () => {
    expect(extractCodexIdentity(unsignedJwt({ exp: 1 }))).toEqual({})
    expect(extractCodexIdentity('garbage')).toEqual({})
  })
})

describe('applyCodexIdentity at login', () => {
  it('records the ChatGPT workspace as the org scope at login', () => {
    const credential = oauth({ access: CODEX_JWT })
    const withIdentity = applyCodexIdentity(credential, 'login')

    expect(withIdentity).toMatchObject({
      accountId: 'chatgpt-acc-1',
      email: 'ada@example.com',
      // The workspace is the subscription pool: org scope at login.
      orgId: 'chatgpt-acc-1',
      orgName: 'plus',
    })
  })

  it('keeps the pi-extracted account id and fills only the missing claims', () => {
    const credential = oauth({
      access: CODEX_JWT,
      accountId: 'pi-extracted-acc',
      email: 'stored@example.com',
    })
    const withIdentity = applyCodexIdentity(credential, 'login')

    // pi-ai's extraction wins over the decode; stored identity wins too.
    expect(withIdentity.accountId).toBe('pi-extracted-acc')
    expect(withIdentity.email).toBe('stored@example.com')
    expect(withIdentity.orgId).toBe('pi-extracted-acc')
    expect(withIdentity.orgName).toBe('plus')
  })

  it('stores the account even when the token carries no identity claims', () => {
    const credential = oauth({ access: unsignedJwt({ exp: 1 }), accountId: 'chatgpt-acc-1' })
    const withIdentity = applyCodexIdentity(credential, 'login')

    // pi-ai guarantees the workspace id (its exchange fails otherwise), so
    // the account is still fully keyed; no email/org claims are invented.
    expect(withIdentity).toMatchObject({ accountId: 'chatgpt-acc-1', orgId: 'chatgpt-acc-1' })
    expect(withIdentity.email).toBeUndefined()
    expect(withIdentity.orgName).toBeUndefined()
  })
})

describe('applyCodexIdentity at refresh', () => {
  it('never rewrites the org scope during refresh', () => {
    const stored = oauth({
      access: CODEX_JWT,
      accountId: 'chatgpt-acc-1',
      email: 'ada@example.com',
      orgId: 'chatgpt-acc-1',
      orgName: 'plus',
    })
    // The refreshed access token reports a different plan/workspace…
    const refreshedAccess = unsignedJwt({
      'https://api.openai.com/auth': {
        chatgpt_account_id: 'other-acc',
        chatgpt_plan_type: 'Pro',
      },
      'https://api.openai.com/profile': { email: 'other@example.com' },
    })
    const refreshed = applyCodexIdentity({ ...stored, access: refreshedAccess }, 'refresh')

    // …and the refresh keeps the stored identity entirely.
    expect(refreshed).toMatchObject({
      accountId: 'other-acc',
      email: 'other@example.com',
      orgId: 'chatgpt-acc-1',
      orgName: 'plus',
    })
  })
})

describe('resolveCredentialIdentityKey (openai-codex)', () => {
  it('keys the account by its email qualified with the ChatGPT workspace', () => {
    const withIdentity = applyCodexIdentity(oauth({ access: CODEX_JWT }), 'login')
    expect(resolveCredentialIdentityKey('openai-codex', withIdentity)).toBe(
      'email:ada@example.com|org:chatgpt-acc-1',
    )
  })

  it('falls back to the workspace-qualified account id when the JWT carries no email', () => {
    const credential = oauth({ access: unsignedJwt({ exp: 1 }), accountId: 'chatgpt-acc-1' })
    const withIdentity = applyCodexIdentity(credential, 'login')
    expect(resolveCredentialIdentityKey('openai-codex', withIdentity)).toBe(
      'account:chatgpt-acc-1|org:chatgpt-acc-1',
    )
  })
})
