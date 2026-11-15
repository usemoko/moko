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

/** Shared state for the org-scoped upgrade match below. */
interface OrgScopedUpgradeContext {
  provider: string
  existing: AuthCredential
  existingIdentityKey: string
  incomingIdentifiers: string[]
  incomingIdentityKey: string
}

/**
 * Whether the incoming org-qualified key claims an org-only stored row: the
 * key is the org itself or is qualified by it.
 *
 * @param {string} incomingIdentityKey - the incoming credential's identity key.
 * @param {string} orgIdentifier - the incoming `org:` identifier.
 * @returns {boolean} true when the key is org-qualified.
 */
function claimsOrgKey(incomingIdentityKey: string, orgIdentifier: string): boolean {
  return incomingIdentityKey === orgIdentifier || incomingIdentityKey.endsWith(`|${orgIdentifier}`)
}

/**
 * Tagged identifiers of the stored row when it shares the incoming org
 * scope (an org-qualified stored key on an OAuth row), else empty: only a
 * same-org stored row's own base identifiers may be claimed.
 *
 * @param {OrgScopedUpgradeContext} context - the upgrade match context.
 * @param {string} orgIdentifier - the incoming `org:` identifier.
 * @returns {string[]} the stored row's identifiers when same-org, else empty.
 */
function sharedOrgIdentifiers(context: OrgScopedUpgradeContext, orgIdentifier: string): string[] {
  if (
    context.existing.type === 'oauth' &&
    context.existingIdentityKey.endsWith(`|${orgIdentifier}`)
  ) {
    return extractOAuthCredentialIdentifiers(context.existing)
  }
  return []
}

/**
 * Whether the incoming credential shares a real (non-repeated) base
 * identifier with the stored row: matching the stored key directly, an
 * org-qualified stored key, or a same-org stored row carrying the
 * identifier. A base identifier that merely repeats the org qualifier's id
 * carries no per-user identity and must not claim another member's
 * same-org row — but a legacy base-only row whose entire key IS that
 * identifier (a pre-org-scope row keyed by the shared workspace id) is
 * claimed, exactly like any other base-only legacy row.
 *
 * @param {OrgScopedUpgradeContext} context - the upgrade match context.
 * @param {string} orgIdentifier - the incoming `org:` identifier.
 * @returns {boolean} true when a shared real base identifier exists.
 */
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

/**
 * Whether the incoming credential and the same-org stored row assert
 * different email identities: when both rows carry an email identifier
 * and they differ, the rows denote two members of the shared org — a
 * per-user identity, not a shared one — so the org-scoped upgrade must
 * never claim the stored row no matter what other identifiers (a
 * workspace-duplicated account id) coincide.
 *
 * @param {OrgScopedUpgradeContext} context - the upgrade match context.
 * @param {string} orgIdentifier - the incoming `org:` identifier.
 * @returns {boolean} true when both rows carry distinct emails.
 */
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

/**
 * Whether an incoming org-qualified key claims the org-only or base-only
 * stored row, or a same-org row whose stored credential shares a base
 * identifier — but never a same-org row asserting a different email
 * identity, which is a distinct member of the shared org.
 *
 * @param {OrgScopedUpgradeContext} context - the upgrade match context.
 * @param {string} orgIdentifier - the incoming `org:` identifier.
 * @returns {boolean} true when the org-qualified key claims the stored row.
 */
function claimsOrgQualifiedRow(context: OrgScopedUpgradeContext, orgIdentifier: string): boolean {
  if (context.existingIdentityKey === orgIdentifier) {
    return true
  }
  if (claimsDistinctEmailIdentity(context, orgIdentifier)) {
    return false
  }
  return claimsSharedBaseIdentifier(context, orgIdentifier)
}

/**
 * One-way org-scoped upgrade: an incoming org-qualified key claims org-only
 * rows, base-only legacy rows, and same-org rows whose stored credential
 * shares a base identifier — but never a same-org row asserting a
 * different email identity, which is a distinct member of the shared org.
 * The reverse never matches — an org-less credential must never clobber an
 * org-scoped row.
 *
 * @param {OrgScopedUpgradeContext} context - the upgrade match context.
 * @returns {boolean} true when the incoming key claims the stored row.
 */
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
