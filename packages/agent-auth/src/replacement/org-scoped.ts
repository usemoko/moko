/**
 * Org-scoped upgrade matching for credential replacement (spec #21).
 *
 * The one-way org-scoped upgrade is skimmed from oh-my-pi's
 * `matchesReplacementCredential` (`packages/ai/src/auth/sqlite-credential-store.ts`,
 * MIT): an incoming org-qualified key claims org-only rows, base-only
 * legacy rows, and same-org rows whose stored credential shares a base
 * identifier — but never a same-org row asserting a different email
 * identity, which is a distinct member of the shared org. The reverse never
 * matches — an org-less credential must never clobber an org-scoped row.
 *
 * Moko-original additions on top of the skimmed upgrade: the distinct-email
 * member guard (`claimsDistinctEmailIdentity`, ticket #29) and the
 * legacy workspace-keyed row claim (a pre-org-scope row whose entire key is
 * the shared workspace id, ticket #21 review).
 */

import {
  ORG_SCOPED_PROVIDERS,
  baseIdentifiers,
  extractOAuthCredentialIdentifiers,
  findIdentifier,
} from '../identity.js'
import type { AuthCredential } from '../types.js'

interface OrgScopedUpgradeContext {
  provider: string
  existing: AuthCredential
  existingIdentityKey: string
  incomingIdentifiers: string[]
  incomingIdentityKey: string
}

function claimsOrgKey(incomingIdentityKey: string, orgIdentifier: string): boolean {
  return incomingIdentityKey === orgIdentifier || incomingIdentityKey.endsWith(`|${orgIdentifier}`)
}

function sharedOrgIdentifiers(context: OrgScopedUpgradeContext, orgIdentifier: string): string[] {
  if (
    context.existing.type === 'oauth' &&
    context.existingIdentityKey.endsWith(`|${orgIdentifier}`)
  ) {
    return extractOAuthCredentialIdentifiers(context.existing)
  }
  return []
}

function claimsSharedBaseIdentifier(
  context: OrgScopedUpgradeContext,
  orgIdentifier: string,
): boolean {
  const orgQualifierId = orgIdentifier.slice('org:'.length)
  const existingIdentifiers = sharedOrgIdentifiers(context, orgIdentifier)
  return baseIdentifiers(context.incomingIdentifiers).some((identifier) => {
    if (
      identifier.slice(identifier.indexOf(':') + 1) === orgQualifierId &&
      context.existingIdentityKey !== identifier
    ) {
      return false
    }
    return (
      context.existingIdentityKey === identifier ||
      context.existingIdentityKey === `${identifier}|${orgIdentifier}` ||
      existingIdentifiers.includes(identifier)
    )
  })
}

function claimsDistinctEmailIdentity(
  context: OrgScopedUpgradeContext,
  orgIdentifier: string,
): boolean {
  if (!context.existingIdentityKey.endsWith(`|${orgIdentifier}`)) {
    return false
  }
  const incomingEmail = findIdentifier(context.incomingIdentifiers, 'email:')
  if (incomingEmail === undefined || context.existing.type !== 'oauth') {
    return false
  }
  const existingEmail = extractOAuthCredentialIdentifiers(context.existing).find((identifier) =>
    identifier.startsWith('email:'),
  )
  return existingEmail !== undefined && existingEmail !== incomingEmail
}

function claimsOrgQualifiedRow(context: OrgScopedUpgradeContext, orgIdentifier: string): boolean {
  if (context.existingIdentityKey === orgIdentifier) {
    return true
  }
  if (claimsDistinctEmailIdentity(context, orgIdentifier)) {
    return false
  }
  return claimsSharedBaseIdentifier(context, orgIdentifier)
}

function claimsOrgScopedRow(context: OrgScopedUpgradeContext): boolean {
  if (ORG_SCOPED_PROVIDERS[context.provider] !== true) {
    return false
  }
  const orgIdentifier = findIdentifier(context.incomingIdentifiers, 'org:')
  if (orgIdentifier === undefined) {
    return false
  }
  if (!claimsOrgKey(context.incomingIdentityKey, orgIdentifier)) {
    return false
  }
  return claimsOrgQualifiedRow(context, orgIdentifier)
}

export { claimsOrgScopedRow, type OrgScopedUpgradeContext }
