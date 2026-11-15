/**
 * Anthropic OAuth identity capture for the credential store (spec #21).
 *
 * Skimmed from oh-my-pi (MIT): the after-exchange bootstrap hook from
 * `packages/ai/src/registry/oauth/anthropic.ts` and the grant-TTL display
 * heuristic from `registry/oauth/anthropic-constants.ts`. The org an access
 * token is scoped to is captured once at login and deliberately never
 * rewritten by refreshes.
 */

import type { OAuthCredential } from '../types.js'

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

/** JSON shape of the CLI bootstrap response (all fields optional). */
interface AnthropicBootstrapResponse {
  oauth_account?: {
    account_uuid?: string
    account_email?: string
    organization_uuid?: string
    organization_name?: string
  }
}

/**
 * Empty/whitespace-only strings carry no identity; everything else does.
 *
 * @param {string | undefined} value - the raw value.
 * @returns {string | undefined} the value when non-empty, else undefined.
 */
function nonEmpty(value: string | undefined): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

/**
 * Parses the bootstrap response body, throwing on malformed JSON.
 *
 * @param {string} body - the raw response body.
 * @returns {AnthropicBootstrapResponse} the parsed payload.
 */
function parseBootstrapBody(body: string): AnthropicBootstrapResponse {
  try {
    return JSON.parse(body) as AnthropicBootstrapResponse
  } catch {
    throw new Error(`Anthropic bootstrap returned invalid JSON: ${body}`)
  }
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
  const data = parseBootstrapBody(body)
  return {
    accountId: nonEmpty(data.oauth_account?.account_uuid),
    email: nonEmpty(data.oauth_account?.account_email),
    orgId: nonEmpty(data.oauth_account?.organization_uuid),
    orgName: nonEmpty(data.oauth_account?.organization_name),
  }
}

/**
 * Boots the signed-in account/org identity, swallowing every failure as
 * `undefined` (an identity-less account is still stored).
 *
 * @param {OAuthCredential} credential - the credential whose access token identifies the account.
 * @param {FetchLike} [fetchImpl] - fetch implementation (injectable for tests).
 * @returns {Promise<AnthropicIdentity | undefined>} the identity slice, or undefined on failure.
 */
async function captureBootstrapIdentity(
  credential: OAuthCredential,
  fetchImpl?: FetchLike,
): Promise<AnthropicIdentity | undefined> {
  try {
    return await fetchAnthropicBootstrapIdentity(credential.access, fetchImpl)
  } catch {
    return undefined
  }
}

/**
 * Anthropic identity capture: fills account (and, at login only,
 * organization) identity from the bootstrap endpoint when the token response
 * left it unset. A refresh with stored identity must not bootstrap at all (a
 * bootstrap org/account must never re-key or overwrite the stored row), and
 * bootstrap failure yields the input credential unchanged.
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
  // nothing to recover, and a login missing only the account id is still
  // fully identified.
  if (nonEmpty(credential.email) !== undefined && (!includeOrg || credential.orgId !== undefined)) {
    return credential
  }
  const bootstrap = await captureBootstrapIdentity(credential, fetchImpl)
  if (bootstrap === undefined) {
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

export { ANTHROPIC_OAUTH_GRANT_TTL_MS, applyAnthropicIdentity, fetchAnthropicBootstrapIdentity }
export type { AnthropicIdentity, FetchLike }
