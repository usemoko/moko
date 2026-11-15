/**
 * OpenAI Codex (ChatGPT) OAuth identity capture for the credential store
 * (spec #21, ticket #27).
 *
 * Skimmed from oh-my-pi (MIT): the JWT claim decode and the
 * `openAICodexProfileHook` after-exchange hook from
 * `packages/ai/src/registry/oauth/openai-codex.ts`. The ChatGPT workspace
 * (`chatgpt_account_id`) is the subscription pool the token draws limits
 * from — one account email can hold several (a personal Plus plan plus a
 * Team seat), and every workspace member shares the workspace id — so the
 * login hook records it as the account's org scope, exactly like upstream,
 * and the credential store keys the account by its per-user identity: the
 * email qualified with the workspace (`email:…|org:…`), so two members of
 * one workspace stay distinct accounts. `chatgpt_plan_type` (the Plus/Pro
 * plan, when the JWT carries it) rides along as the org display name so
 * accounts are identifiable in the gui.
 *
 * pi-ai's own Codex flow already extracts `chatgpt_account_id` from the
 * access token (it fails the exchange otherwise); this hook decodes the
 * remaining identity claims — the profile email and the plan type — from
 * the access-token JWT. Upstream also reads the token endpoint's `id_token`;
 * pi-ai's token response handling discards `id_token`, so in moko the access
 * token is the only decode source.
 */

import type { OAuthCredential } from '../types.js'

/** JWT claim path carrying the ChatGPT workspace/plan claims. */
const CODEX_JWT_CLAIM_PATH = 'https://api.openai.com/auth'
/** JWT claim path carrying the profile email. */
const CODEX_JWT_PROFILE_CLAIM = 'https://api.openai.com/profile'

/** Identity slice decoded from the access-token JWT claims. */
interface CodexIdentity {
  /** The ChatGPT workspace id (the subscription pool). */
  accountId?: string
  /** Lower-cased account email. */
  email?: string
  /** Lower-cased plan type (`plus`, `pro`, …), when the JWT carries it. */
  planType?: string
}

/** JSON shape of the decoded Codex access-token JWT payload (all optional). */
interface CodexJwtPayload {
  [CODEX_JWT_CLAIM_PATH]?: {
    chatgpt_account_id?: string
    chatgpt_plan_type?: string
  }
  [CODEX_JWT_PROFILE_CLAIM]?: {
    email?: string
  }
}

/**
 * Decodes a JWT payload segment without verifying the signature: the
 * identity claims are advisory metadata, never authorization material, and
 * the provider call itself authenticates the token. Returns null on any
 * malformed input.
 *
 * @param {string} token - the JWT (header.payload.signature).
 * @returns {CodexJwtPayload | undefined} the decoded payload, or undefined when undecodable.
 */
function decodeCodexJwt(token: string): CodexJwtPayload | undefined {
  try {
    const parts = token.split('.')
    if (parts.length !== 3) {
      return undefined
    }
    const payload = parts[1] ?? ''
    // JWT segments are base64url; Buffer's base64 decoder wants the padded
    // standard alphabet.
    const normalized = payload.replaceAll('-', '+').replaceAll('_', '/')
    const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=')
    return JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as CodexJwtPayload
  } catch {
    return undefined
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
 * The identity slice from a Codex access-token JWT: the ChatGPT workspace
 * id, the lower-cased profile email, and the lower-cased plan type. Returns
 * an empty slice when the token is undecodable or carries no claims.
 *
 * @param {string} accessToken - the OAuth access token (a JWT).
 * @returns {CodexIdentity} the decoded identity slice.
 */
function extractCodexIdentity(accessToken: string): CodexIdentity {
  const payload = decodeCodexJwt(accessToken)
  const auth = payload?.[CODEX_JWT_CLAIM_PATH]
  const accountId = nonEmpty(auth?.chatgpt_account_id?.trim())
  const email = nonEmpty(payload?.[CODEX_JWT_PROFILE_CLAIM]?.email?.trim().toLowerCase())
  const planType = nonEmpty(auth?.chatgpt_plan_type?.trim().toLowerCase())
  return {
    ...(accountId === undefined ? {} : { accountId }),
    ...(email === undefined ? {} : { email }),
    ...(planType === undefined ? {} : { planType }),
  }
}

/**
 * OpenAI Codex identity capture: fills the account identity from the
 * access-token JWT claims when the token exchange left it unset. At login
 * the pi-ai-extracted identity (accountId, email) wins over the decode and
 * the ChatGPT workspace is recorded as the account's org scope (upstream
 * `openAICodexProfileHook`, MIT); at refresh the decoded claims update the
 * account identity but the stored org scope always wins — a refresh must
 * never re-key the stored row. pi-ai guarantees the workspace id is present
 * on fresh credentials (its exchange fails otherwise), so a claim-less
 * token still stores a fully keyed account.
 *
 * @param {OAuthCredential} credential - the freshly exchanged credential.
 * @param {'login' | 'refresh'} phase - login captures the org scope; refresh never does.
 * @returns {OAuthCredential} the credential with decoded identity.
 */
function applyCodexIdentity(
  credential: OAuthCredential,
  phase: 'login' | 'refresh',
): OAuthCredential {
  const decoded = extractCodexIdentity(credential.access)
  if (phase === 'refresh') {
    const accountId = decoded.accountId ?? credential.accountId
    const email = decoded.email ?? credential.email
    return {
      ...credential,
      ...(accountId === undefined ? {} : { accountId }),
      ...(email === undefined ? {} : { email }),
    }
  }
  // At login the pi-ai-extracted identity wins over the JWT decode; the
  // decode fills only the claims the exchange left unset.
  const accountId = credential.accountId ?? decoded.accountId
  const email = credential.email ?? decoded.email
  return {
    ...credential,
    ...(accountId === undefined ? {} : { accountId }),
    ...(email === undefined ? {} : { email }),
    // The ChatGPT workspace is the subscription pool: org scope at login.
    ...(accountId === undefined ? {} : { orgId: accountId }),
    ...(decoded.planType === undefined ? {} : { orgName: decoded.planType }),
  }
}

export {
  applyCodexIdentity,
  CODEX_JWT_CLAIM_PATH,
  CODEX_JWT_PROFILE_CLAIM,
  decodeCodexJwt,
  extractCodexIdentity,
}
export type { CodexIdentity, CodexJwtPayload }
