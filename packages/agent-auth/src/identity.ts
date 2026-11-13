/**
 * Identity resolution for the credential store (spec #21).
 *
 * Skimmed from oh-my-pi (MIT): `resolveCredentialIdentityKey` /
 * `matchesReplacementCredential` from
 * `packages/ai/src/auth/sqlite-credential-store.ts` and the Anthropic
 * after-exchange bootstrap hook from `packages/ai/src/registry/oauth/anthropic.ts`.
 * Identity keys are `email|org`-style composite identifiers so one email can
 * hold several subscriptions side by side (a work seat plus a personal plan).
 */

import type { AuthCredential, OAuthCredential } from './types.js'

/**
 * Absolute lifetime of an Anthropic OAuth grant family, anchored at the
 * interactive login. Refresh-token rotation does NOT extend it: ~30 days
 * after authorization the token endpoint returns
 * `invalid_grant: "Refresh token expired"` and only a fresh interactive
 * login recovers the account. Display heuristic for a "re-login needed soon"
 * UI state, not a wire contract. Vendored from oh-my-pi
 * `registry/oauth/anthropic-constants.ts` (MIT).
 */
const ANTHROPIC_OAUTH_GRANT_TTL_MS = 30 * 24 * 60 * 60 * 1000

/**
 * Providers whose identity is scoped by organization/workspace: one account
 * email can hold several subscriptions (e.g. a Team seat plus a personal
 * Max plan), so the org qualifier rides on the base identity.
 */
const ORG_SCOPED_PROVIDERS: Record<string, true> = { anthropic: true }

const BOOTSTRAP_URL = 'https://api.anthropic.com/api/claude_cli/bootstrap'
const BOOTSTRAP_MODEL = 'claude-opus-4-8'
/** Vendored substitute for upstream's claude-code version fingerprint. */
const CLAUDE_CODE_USER_AGENT = 'claude-code/2.0.56'
const BOOTSTRAP_TIMEOUT_MS = 30_000

/** Account + organization identity slice from the CLI bootstrap endpoint. */
interface AnthropicIdentity {
  accountId?: string
  email?: string
  orgId?: string
  orgName?: string
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

// The three normalizers below are the lockstep contract between identity
// extraction (serialize/upsert) and identity matching: a value must
// normalize identically on both paths or same-account re-logins would
// insert duplicate rows. Distinct rules per field: ids trim, emails trim +
// lower-case, stored keys trim only.
function nonEmpty(value: string | undefined): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function normalizeStoredAccountId(accountId: string | null | undefined): string | null {
  const normalized = accountId?.trim()
  return normalized && normalized.length > 0 ? normalized : null
}

function normalizeStoredEmail(email: string | null | undefined): string | null {
  const normalized = email?.trim().toLowerCase()
  return normalized && normalized.length > 0 ? normalized : null
}

/**
 * Trims and validates a stored identity key column value.
 *
 * @param {string | null | undefined} identityKey - the raw column value.
 * @returns {string | null} the trimmed key, or null when empty.
 */
function normalizeIdentityKey(identityKey: string | null | undefined): string | null {
  const normalized = identityKey?.trim()
  return normalized && normalized.length > 0 ? normalized : null
}

/**
 * Fetches the signed-in account/org identity Claude Code's CLI bootstrap
 * reports. Throws on HTTP or JSON failure; callers (the identity hook)
 * swallow and continue identity-less.
 *
 * @param {string} accessToken - the OAuth access token.
 * @param {FetchLike} [fetchImpl] - fetch implementation (injectable for tests).
 * @returns {Promise<AnthropicIdentity>} the account/org identity slice.
 */
async function fetchAnthropicBootstrapIdentity(
  accessToken: string,
  fetchImpl: FetchLike = fetch,
): Promise<AnthropicIdentity> {
  const url = `${BOOTSTRAP_URL}?entrypoint=cli&model=${encodeURIComponent(BOOTSTRAP_MODEL)}`
  const response = await fetchImpl(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json, text/plain, */*',
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      'User-Agent': CLAUDE_CODE_USER_AGENT,
      'anthropic-beta': 'oauth-2025-04-20',
    },
    signal: AbortSignal.timeout(BOOTSTRAP_TIMEOUT_MS),
  })
  const body = await response.text()
  if (!response.ok) {
    throw new Error(`Anthropic bootstrap failed: status=${response.status}; body=${body}`)
  }
  let data: {
    oauth_account?: {
      account_uuid?: string
      account_email?: string
      organization_uuid?: string
      organization_name?: string
    }
  }
  try {
    data = JSON.parse(body) as typeof data
  } catch {
    throw new Error(`Anthropic bootstrap returned invalid JSON: ${body}`)
  }
  return {
    accountId: nonEmpty(data.oauth_account?.account_uuid),
    email: nonEmpty(data.oauth_account?.account_email),
    orgId: nonEmpty(data.oauth_account?.organization_uuid),
    orgName: nonEmpty(data.oauth_account?.organization_name),
  }
}

/**
 * Anthropic identity capture: fills account (and, at login only,
 * organization) identity from the bootstrap endpoint when the token response
 * left it unset. The org an access token is scoped to is captured once at
 * login and deliberately never rewritten by refreshes — re-keying stored
 * credentials silently is avoided. Bootstrap failure yields the input
 * unchanged (an identity-less account is still stored).
 *
 * @param {OAuthCredential} credential - the freshly exchanged credential.
 * @param {'login' | 'refresh'} phase - login captures org identity; refresh never does.
 * @param {FetchLike} [fetchImpl] - fetch implementation (injectable for tests).
 * @returns {Promise<OAuthCredential>} the credential with recovered identity.
 */
async function applyAnthropicIdentity(
  credential: OAuthCredential,
  phase: 'login' | 'refresh',
  fetchImpl?: FetchLike,
): Promise<OAuthCredential> {
  const includeOrg = phase === 'login'
  // The email is the primary identity: when it is already known there is
  // nothing to recover. A refresh with stored identity must not bootstrap at
  // all (a bootstrap org/account must never re-key or overwrite the stored
  // row), and a login missing only the account id is still fully identified.
  if (nonEmpty(credential.email) !== undefined && (!includeOrg || credential.orgId !== undefined)) {
    return credential
  }
  let bootstrap: AnthropicIdentity
  try {
    bootstrap = await fetchAnthropicBootstrapIdentity(credential.access, fetchImpl)
  } catch {
    return credential
  }
  return {
    ...credential,
    accountId: credential.accountId ?? bootstrap.accountId,
    // The applied email is trimmed: provider payloads are known to pad the
    // address with whitespace, and the stored value feeds the identity key.
    email: credential.email ?? nonEmpty(bootstrap.email?.trim()),
    ...(includeOrg
      ? {
          orgId: credential.orgId ?? bootstrap.orgId,
          orgName: credential.orgName ?? bootstrap.orgName,
        }
      : {}),
  }
}

/**
 * Tagged identity identifiers extracted from an OAuth credential:
 * `email:` (lower-cased), `account:`, `project:`, `org:`.
 */
function extractOAuthCredentialIdentifiers(credential: OAuthCredential): string[] {
  const identifiers = new Set<string>()
  const accountId = normalizeStoredAccountId(credential.accountId)
  if (accountId) identifiers.add(`account:${accountId}`)
  const email = normalizeStoredEmail(credential.email)
  if (email) identifiers.add(`email:${email}`)
  const projectId = normalizeStoredAccountId(credential.projectId)
  if (projectId) identifiers.add(`project:${projectId}`)
  const orgId = normalizeStoredAccountId(credential.orgId)
  if (orgId) identifiers.add(`org:${orgId}`)
  return [...identifiers]
}

/**
 * Identity key for a provider from tagged identifiers. Org-scoped providers
 * qualify the base identity (email ?? account ?? project) with the org, so
 * two subscriptions on one email stay distinct rows; the org alone still
 * distinguishes a row when no base identity exists.
 */
function resolveProviderCredentialIdentityKey(
  provider: string,
  identifiers: string[],
): string | null {
  const emailIdentifier = identifiers.find((identifier) => identifier.startsWith('email:'))
  if (ORG_SCOPED_PROVIDERS[provider] === true) {
    const base =
      emailIdentifier ??
      identifiers.find((identifier) => identifier.startsWith('account:')) ??
      identifiers.find((identifier) => identifier.startsWith('project:'))
    const orgIdentifier = identifiers.find((identifier) => identifier.startsWith('org:'))
    if (base) return orgIdentifier ? `${base}|${orgIdentifier}` : base
    // No base identity at all: the org alone still distinguishes the row.
    return orgIdentifier ?? null
  }
  const accountIdentifier = identifiers.find((identifier) => identifier.startsWith('account:'))
  if (accountIdentifier) return accountIdentifier
  if (emailIdentifier) return emailIdentifier
  const projectIdentifier = identifiers.find((identifier) => identifier.startsWith('project:'))
  return projectIdentifier ?? null
}

/**
 * Identity key of a credential: `email:<address>|org:<id>` for org-scoped
 * providers, `account:`/`email:`/`project:` otherwise; null for an API key
 * or an OAuth credential without any identity.
 */
function resolveCredentialIdentityKey(provider: string, credential: AuthCredential): string | null {
  if (credential.type === 'api_key') return null
  return resolveProviderCredentialIdentityKey(
    provider,
    extractOAuthCredentialIdentifiers(credential),
  )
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
 */
function matchesReplacementCredential(
  provider: string,
  existing: AuthCredential | null,
  existingIdentityKey: string | null,
  incoming: AuthCredential,
): boolean {
  if (!existing || existing.type !== incoming.type) return false
  if (incoming.type === 'api_key') {
    return existing.type === 'api_key' && existing.key === incoming.key
  }
  const incomingIdentifiers = extractOAuthCredentialIdentifiers(incoming)
  const incomingIdentityKey = resolveProviderCredentialIdentityKey(provider, incomingIdentifiers)
  if (incomingIdentityKey === null) return false
  if (incomingIdentityKey === existingIdentityKey) {
    // Equal keys are not automatically the same identity: the incoming
    // credential must not assert a conflicting account identity. A base
    // identifier that merely repeats the org qualifier's id (a workspace id
    // duplicated into the account slot) carries no per-user identity, so an
    // incoming credential whose key was established by a different, real
    // base (an email) while also claiming that junk account id conflicts
    // with the stored row and must not replace it. When the repeated
    // identifier IS the key's own base the replacement stands — the whole
    // identity is the shared workspace id, so both rows denote the same
    // subscription.
    const pipe = incomingIdentityKey.indexOf('|')
    const keyBase = pipe >= 0 ? incomingIdentityKey.slice(0, pipe) : incomingIdentityKey
    const orgMarker = '|org:'
    const markerAt = incomingIdentityKey.lastIndexOf(orgMarker)
    const orgQualifierId =
      markerAt >= 0
        ? incomingIdentityKey.slice(markerAt + orgMarker.length)
        : incomingIdentityKey.startsWith('org:')
          ? incomingIdentityKey.slice('org:'.length)
          : null
    if (orgQualifierId !== null) {
      for (const identifier of incomingIdentifiers) {
        const isBase =
          identifier.startsWith('email:') ||
          identifier.startsWith('account:') ||
          identifier.startsWith('project:')
        if (!isBase) continue
        if (identifier.slice(identifier.indexOf(':') + 1) !== orgQualifierId) continue
        if (identifier !== keyBase) return false
      }
    }
    return true
  }
  if (existingIdentityKey === null) return false
  if (ORG_SCOPED_PROVIDERS[provider] !== true) return false

  const orgIdentifier = incomingIdentifiers.find((identifier) => identifier.startsWith('org:'))
  if (orgIdentifier === undefined) return false
  if (incomingIdentityKey !== orgIdentifier && !incomingIdentityKey.endsWith(`|${orgIdentifier}`)) {
    return false
  }
  if (existingIdentityKey === orgIdentifier) return true
  const existingIdentifiers =
    existing.type === 'oauth' && existingIdentityKey.endsWith(`|${orgIdentifier}`)
      ? extractOAuthCredentialIdentifiers(existing)
      : null
  // A base identifier that merely repeats the org qualifier's id carries no
  // per-user identity and must not claim another member's same-org row.
  const orgQualifierId = orgIdentifier.slice('org:'.length)
  for (const identifier of incomingIdentifiers) {
    const isBase =
      identifier.startsWith('email:') ||
      identifier.startsWith('account:') ||
      identifier.startsWith('project:')
    if (!isBase) continue
    if (identifier.slice(identifier.indexOf(':') + 1) === orgQualifierId) continue
    if (existingIdentityKey === identifier) return true
    if (existingIdentityKey === `${identifier}|${orgIdentifier}`) return true
    if (existingIdentifiers?.includes(identifier)) return true
  }
  return false
}

export {
  ANTHROPIC_OAUTH_GRANT_TTL_MS,
  applyAnthropicIdentity,
  fetchAnthropicBootstrapIdentity,
  matchesReplacementCredential,
  normalizeIdentityKey,
  resolveCredentialIdentityKey,
  resolveProviderCredentialIdentityKey,
  type AnthropicIdentity,
  type FetchLike,
}
