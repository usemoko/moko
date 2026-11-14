/**
 * Replacement matching for the credential store (spec #21).
 *
 * Skimmed from oh-my-pi (MIT): `matchesReplacementCredential` from
 * `packages/ai/src/auth/sqlite-credential-store.ts` — whether upserting an
 * incoming credential replaces the active stored row holding an existing
 * one instead of inserting a new row beside it.
 */

import {
  ORG_SCOPED_PROVIDERS,
  baseIdentifiers,
  extractOAuthCredentialIdentifiers,
  findIdentifier,
  resolveProviderCredentialIdentityKey,
} from './identity.js'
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
 * email) while also claiming that junk account id conflicts with the
 * stored row and must not replace it. When the repeated identifier IS the
 * key's own base the replacement stands — the whole identity is the shared
 * workspace id, so both rows denote the same subscription.
 *
 * @param {string[]} incomingIdentifiers - tagged identifiers of the incoming credential.
 * @param {string} incomingIdentityKey - the incoming credential's identity key.
 * @returns {boolean} true when a conflicting base identifier is claimed.
 */
function hasConflictingBaseIdentifier(
  incomingIdentifiers: string[],
  incomingIdentityKey: string,
): boolean {
  const pipe = incomingIdentityKey.indexOf('|')
  const keyBase = pipe === -1 ? incomingIdentityKey : incomingIdentityKey.slice(0, pipe)
  const orgQualifierId = extractOrgQualifierId(incomingIdentityKey)
  if (orgQualifierId === undefined) {
    return false
  }
  return baseIdentifiers(incomingIdentifiers).some(
    (identifier) =>
      identifier.slice(identifier.indexOf(':') + 1) === orgQualifierId && identifier !== keyBase,
  )
}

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
 * same-org row.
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
    if (identifier.slice(identifier.indexOf(':') + 1) === orgQualifierId) {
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
  if (claimsOrgKey(context.incomingIdentityKey, orgIdentifier)) {
    if (context.existingIdentityKey === orgIdentifier) {
      return true
    }
    if (claimsDistinctEmailIdentity(context, orgIdentifier)) {
      return false
    }
    return claimsSharedBaseIdentifier(context, orgIdentifier)
  }
  return false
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
    return !hasConflictingBaseIdentifier(context.incomingIdentifiers, context.incomingIdentityKey)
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
 * org qualifier's id while the key's base is a different identifier claims a
 * conflicting identity and is rejected — plus a one-way org-scoped upgrade:
 * an incoming org-qualified key claims org-only rows, base-only legacy rows,
 * and same-org rows whose stored credential shares a base identifier. The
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
