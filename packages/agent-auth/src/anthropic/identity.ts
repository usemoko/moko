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

const ANTHROPIC_OAUTH_GRANT_TTL_MS = 30 * 24 * 60 * 60 * 1000

const BOOTSTRAP_URL = 'https://api.anthropic.com/api/claude_cli/bootstrap'
const BOOTSTRAP_MODEL = 'claude-opus-4-8'
const CLAUDE_CODE_USER_AGENT = 'claude-code/2.0.56'
const BOOTSTRAP_TIMEOUT_MS = 30_000

interface AnthropicIdentity {
  accountId?: string
  email?: string
  orgId?: string
  orgName?: string
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

interface AnthropicBootstrapResponse {
  oauth_account?: {
    account_uuid?: string
    account_email?: string
    organization_uuid?: string
    organization_name?: string
  }
}

function nonEmpty(value: string | undefined): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function parseBootstrapBody(body: string): AnthropicBootstrapResponse {
  try {
    return JSON.parse(body) as AnthropicBootstrapResponse
  } catch {
    throw new Error(`Anthropic bootstrap returned invalid JSON: ${body}`)
  }
}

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

async function applyAnthropicIdentity(
  credential: OAuthCredential,
  phase: 'login' | 'refresh',
  fetchImpl?: FetchLike,
): Promise<OAuthCredential> {
  const includeOrg = phase === 'login'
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
