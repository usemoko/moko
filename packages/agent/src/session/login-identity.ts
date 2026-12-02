import type { OAuthCredential } from '@earendil-works/pi-ai'
import {
  applyAnthropicIdentity,
  applyCodexIdentity,
  applyKimiIdentity,
  resolveCredentialIdentityKey,
} from '@moko/agent-auth'

import type { SessionContext } from './types.js'

const ANTHROPIC = 'anthropic'
const KIMI = 'kimi-coding'
const OPENAI_CODEX = 'openai-codex'

function applyIdentityHook(
  provider: string,
  credential: OAuthCredential,
): Promise<OAuthCredential> {
  if (provider === ANTHROPIC) {
    return applyAnthropicIdentity(credential, 'login')
  }
  if (provider === KIMI) {
    return Promise.resolve(applyKimiIdentity(credential))
  }
  if (provider === OPENAI_CODEX) {
    return Promise.resolve(applyCodexIdentity(credential, 'login'))
  }
  return Promise.resolve(credential)
}

function retireIdentitylessRows(ctx: SessionContext, provider: string): void {
  for (const row of ctx.credentialStore.listAuthCredentials(provider)) {
    if (resolveCredentialIdentityKey(provider, row.credential) === undefined) {
      ctx.credentialStore.deleteAuthCredential(row.id, 'replaced by device login')
    }
  }
}

async function applyOAuthIdentity(
  ctx: SessionContext,
  provider: string,
  credential: OAuthCredential,
): Promise<OAuthCredential> {
  const withIdentity = await applyIdentityHook(provider, credential)
  if (resolveCredentialIdentityKey(provider, withIdentity) === undefined) {
    retireIdentitylessRows(ctx, provider)
  }
  return withIdentity
}

export { applyOAuthIdentity }
