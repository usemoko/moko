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
import { claimsOrgScopedRow } from './replacement/org-scoped.js'
import type { AuthCredential, OAuthCredential } from './types.js'

interface CredentialReplacement {
  provider: string
  existing?: AuthCredential
  existingIdentityKey?: string
  incoming: AuthCredential
}

function isSameApiKey(existing: AuthCredential, incoming: AuthCredential): boolean {
  return existing.type === 'api_key' && incoming.type === 'api_key' && existing.key === incoming.key
}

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

interface OAuthReplacementContext {
  provider: string
  existing: AuthCredential
  existingIdentityKey?: string
  incoming: OAuthCredential
  incomingIdentifiers: string[]
  incomingIdentityKey: string
}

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
