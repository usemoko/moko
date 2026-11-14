/**
 * Replacement matching for the credential store (spec #21).
 *
 * Skimmed from oh-my-pi (MIT): `matchesReplacementCredential` from
 * `packages/ai/src/auth/sqlite-credential-store.ts` — whether upserting an
 * incoming credential replaces the active stored row holding an existing
 * one instead of inserting a new row beside it.
 */

import {
  baseIdentifiers,
  extractOAuthCredentialIdentifiers,
  resolveProviderCredentialIdentityKey,
} from './identity.js'
import { claimsOrgScopedRow } from './replacement-org-scoped.js'
import type { AuthCredential, OAuthCredential } from './types.js'

/**
 * Inputs for {@link matchesReplacementCredential}: the stored row a login
 * would replace and the incoming credential.
 */
interface CredentialReplacement {
  /** Provider id. */
  provider: string
  /** The active stored row being considered, when one exists. */
  existing?: AuthCredential
  /** Normalized `identity_key` column value of `existing`. */
  existingIdentityKey?: string
  /** The incoming credential. */
  incoming: AuthCredential
}

/**
 * Exact API-key replacement: same key string.
 *
 * @param {AuthCredential} existing - the stored credential.
 * @param {AuthCredential} incoming - the incoming credential.
 * @returns {boolean} true when both are the same API key.
 */
function isSameApiKey(existing: AuthCredential, incoming: AuthCredential): boolean {
  return existing.type === 'api_key' && incoming.type === 'api_key' && existing.key === incoming.key
}

/**
 * The org qualifier id carried by an identity key: the id after the last
 * `|org:` marker, or after a leading `org:` when the key is org-only.
 *
 * @param {string} identityKey - the identity key to split.
 * @returns {string | undefined} the org qualifier id, if the key carries one.
 */
function extractOrgQualifierId(identityKey: string): string | undefined {
  const marker = '|org:'
  const markerAt = identityKey.lastIndexOf(marker)
  if (markerAt !== -1) {
    return identityKey.slice(markerAt + marker.length)
  }
  if (identityKey.startsWith('org:')) {
    return identityKey.slice('org:'.length)
  }
  return undefined
}

/**
 * Whether an incoming credential whose identity key equals the stored key
 * nonetheless asserts a conflicting account identity: a base identifier
 * that merely repeats the org qualifier's id (a workspace id duplicated
 * into the account slot) carries no per-user identity, so an incoming
 * credential whose key was established by a different, real base (an
 * email) while also claiming that repeated identifier conflicts with the
 * stored row and must not replace it — unless the stored row itself
 * asserts the same identifier, in which case it is the provider's
 * canonical account claim (for Codex the ChatGPT workspace id fills both
 * the account slot and the org slot) and the replacement stands. When the
 * repeated identifier IS the key's own base the replacement also stands —
 * the whole identity is the shared workspace id, so both rows denote the
 * same subscription.
 *
 * @param {string[]} incomingIdentifiers - tagged identifiers of the incoming credential.
 * @param {string} incomingIdentityKey - the incoming credential's identity key.
 * @param {string[]} existingIdentifiers - tagged identifiers of the stored row.
 * @returns {boolean} true when a conflicting base identifier is claimed.
 */
function hasConflictingBaseIdentifier(
  incomingIdentifiers: string[],
  incomingIdentityKey: string,
  existingIdentifiers: string[],
): boolean {
  const pipe = incomingIdentityKey.indexOf('|')
  const keyBase = pipe === -1 ? incomingIdentityKey : incomingIdentityKey.slice(0, pipe)
  const orgQualifierId = extractOrgQualifierId(incomingIdentityKey)
  if (orgQualifierId === undefined) {
    return false
  }
  return baseIdentifiers(incomingIdentifiers).some(
    (identifier) =>
      identifier.slice(identifier.indexOf(':') + 1) === orgQualifierId &&
      identifier !== keyBase &&
      !existingIdentifiers.includes(identifier),
  )
}

/** Shared state for the OAuth replacement match below. */
interface OAuthReplacementContext {
  provider: string
  existing: AuthCredential
  existingIdentityKey?: string
  incoming: OAuthCredential
  incomingIdentifiers: string[]
  incomingIdentityKey: string
}

/**
 * OAuth replacement match: equal identity keys (modulo the conflicting
 * repeated-base-identifier guard), then the one-way org-scoped upgrade.
 *
 * @param {OAuthReplacementContext} context - the OAuth match context.
 * @returns {boolean} true when the incoming credential claims the stored row.
 */
function matchesOAuthReplacement(context: OAuthReplacementContext): boolean {
  if (context.incomingIdentityKey === context.existingIdentityKey) {
    const existingIdentifiers =
      context.existing.type === 'oauth' ? extractOAuthCredentialIdentifiers(context.existing) : []
    return !hasConflictingBaseIdentifier(
      context.incomingIdentifiers,
      context.incomingIdentityKey,
      existingIdentifiers,
    )
  }
  if (context.existingIdentityKey === undefined) {
    return false
  }
  return claimsOrgScopedRow({
    provider: context.provider,
    existing: context.existing,
    existingIdentityKey: context.existingIdentityKey,
    incomingIdentifiers: context.incomingIdentifiers,
    incomingIdentityKey: context.incomingIdentityKey,
  })
}

/**
 * Whether upserting `incoming` replaces the active row holding `existing`
 * (stored under `existingIdentityKey`) instead of inserting a new row beside
 * it. API keys match by exact key equality. OAuth matches on equal identity
 * keys — except an incoming credential whose account id merely repeats the
 * org qualifier's id while the key's base is a different identifier claims
 * a conflicting identity and is rejected, unless the stored row asserts
 * that same identifier (the provider's canonical account claim, e.g. the
 * ChatGPT workspace id) — plus a one-way org-scoped upgrade: an incoming
 * org-qualified key claims org-only rows, base-only legacy rows, and
 * same-org rows whose stored credential shares a base identifier. The
 * reverse never matches — an org-less credential must never clobber an
 * org-scoped row.
 *
 * @param {CredentialReplacement} replacement - the candidate replacement inputs.
 * @returns {boolean} true when the incoming credential replaces the stored row.
 */
function matchesReplacementCredential(replacement: CredentialReplacement): boolean {
  const { provider, existing, existingIdentityKey, incoming } = replacement
  if (existing === undefined || existing.type !== incoming.type) {
    return false
  }
  if (incoming.type === 'api_key') {
    return isSameApiKey(existing, incoming)
  }
  const incomingIdentifiers = extractOAuthCredentialIdentifiers(incoming)
  const incomingIdentityKey = resolveProviderCredentialIdentityKey(provider, incomingIdentifiers)
  if (incomingIdentityKey === undefined) {
    return false
  }
  return matchesOAuthReplacement({
    provider,
    existing,
    existingIdentityKey,
    incoming,
    incomingIdentifiers,
    incomingIdentityKey,
  })
}

export { matchesReplacementCredential, type CredentialReplacement }
