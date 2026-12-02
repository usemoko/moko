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

const CODEX_JWT_CLAIM_PATH = 'https://api.openai.com/auth'
const CODEX_JWT_PROFILE_CLAIM = 'https://api.openai.com/profile'

interface CodexIdentity {
  accountId?: string
  email?: string
  planType?: string
}

interface CodexJwtPayload {
  [CODEX_JWT_CLAIM_PATH]?: {
    chatgpt_account_id?: string
    chatgpt_plan_type?: string
  }
  [CODEX_JWT_PROFILE_CLAIM]?: {
    email?: string
  }
}

function decodeCodexJwt(token: string): CodexJwtPayload | undefined {
  try {
    const parts = token.split('.')
    if (parts.length !== 3) {
      return undefined
    }
    const payload = parts[1] ?? ''
    const normalized = payload.replaceAll('-', '+').replaceAll('_', '/')
    const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=')
    return JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as CodexJwtPayload
  } catch {
    return undefined
  }
}

function nonEmpty(value: string | undefined): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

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
  const accountId = credential.accountId ?? decoded.accountId
  const email = credential.email ?? decoded.email
  return {
    ...credential,
    ...(accountId === undefined ? {} : { accountId }),
    ...(email === undefined ? {} : { email }),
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
