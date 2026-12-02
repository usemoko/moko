/**
 * Kimi account identity capture for the credential store (spec #21,
 * ticket #28).
 *
 * Kimi's token endpoint issues JWT access tokens whose claims identify the
 * account: upstream's KDL flow declares `account-id claim="user_id|sub"`
 * (`packages/catalog/src/compat/rules/auth/kimi-code.kdl`), read from the
 * credential material after the exchange. pi-ai's hand-written Kimi flow
 * keeps only access/refresh/expires, so the claim decode is vendored here
 * (the `decodeJwt` helper follows oh-my-pi's Codex JWT hook,
 * `registry/oauth/openai-codex.ts`, MIT): identity only, no signature
 * verification. Opaque (non-JWT) access tokens simply stay identity-less —
 * the account then falls back to the credential-type key, and a fresh
 * device login supersedes the provider's identity-less rows (see the
 * session's Kimi login).
 */

import type { OAuthCredential } from '../types.js'

interface KimiTokenClaims {
  user_id?: string
  sub?: string
}

function decodeJwt<T>(token: string): T | undefined {
  const parts = token.split('.')
  if (parts.length < 2) {
    return undefined
  }
  const payload = parts[1]?.replaceAll('-', '+').replaceAll('_', '/')
  if (payload === undefined) {
    return undefined
  }
  try {
    return JSON.parse(atob(payload)) as T
  } catch {
    return undefined
  }
}

function applyKimiIdentity(credential: OAuthCredential): OAuthCredential {
  if (credential.accountId !== undefined) {
    return credential
  }
  const claims = decodeJwt<KimiTokenClaims>(credential.access)
  const accountId = claims?.user_id ?? claims?.sub
  if (typeof accountId !== 'string' || accountId.length === 0) {
    return credential
  }
  return { ...credential, accountId }
}

export { applyKimiIdentity, decodeJwt }
export type { KimiTokenClaims }
