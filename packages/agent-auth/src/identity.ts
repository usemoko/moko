/**
 * Identity key resolution for the credential store (spec #21).
 *
 * Skimmed from oh-my-pi (MIT): `resolveCredentialIdentityKey` from
 * `packages/ai/src/auth/sqlite-credential-store.ts`. Identity keys are
 * `email|org`-style composite identifiers so one email can hold several
 * subscriptions side by side (a work seat plus a personal plan). Row
 * replacement matching lives in `replacement.ts`; the Anthropic bootstrap
 * identity-capture hook lives in `anthropic-identity.ts`.
 */

import { createHash } from 'node:crypto'

import type { AuthCredential, OAuthCredential } from './types.js'

const ORG_SCOPED_PROVIDERS: Record<string, true> = { anthropic: true, 'openai-codex': true }

function normalizeStoredAccountId(accountId: string | null | undefined): string | undefined {
  const normalized = accountId?.trim()
  return normalized !== undefined && normalized.length > 0 ? normalized : undefined
}

function normalizeStoredEmail(email: string | null | undefined): string | undefined {
  const normalized = email?.trim().toLowerCase()
  return normalized !== undefined && normalized.length > 0 ? normalized : undefined
}

function normalizeIdentityKey(identityKey: string | null | undefined): string | undefined {
  const normalized = identityKey?.trim()
  return normalized !== undefined && normalized.length > 0 ? normalized : undefined
}

function findIdentifier(identifiers: string[], tag: string): string | undefined {
  return identifiers.find((identifier) => identifier.startsWith(tag))
}

function baseIdentifiers(identifiers: string[]): string[] {
  return identifiers.filter(
    (identifier) =>
      identifier.startsWith('email:') ||
      identifier.startsWith('account:') ||
      identifier.startsWith('project:'),
  )
}

function extractOAuthCredentialIdentifiers(credential: OAuthCredential): string[] {
  const candidates: [string, string | null | undefined][] = [
    ['account:', credential.accountId],
    ['email:', credential.email],
    ['project:', credential.projectId],
    ['org:', credential.orgId],
  ]
  const identifiers = new Set<string>()
  for (const [tag, value] of candidates) {
    const normalized =
      tag === 'email:' ? normalizeStoredEmail(value) : normalizeStoredAccountId(value)
    if (normalized !== undefined) {
      identifiers.add(`${tag}${normalized}`)
    }
  }
  return [...identifiers]
}

function resolveOrgScopedBaseIdentity(
  identifiers: string[],
  emailIdentifier?: string,
): string | undefined {
  return (
    emailIdentifier ??
    findIdentifier(identifiers, 'account:') ??
    findIdentifier(identifiers, 'project:')
  )
}

function resolveOrgScopedIdentityKey(
  identifiers: string[],
  emailIdentifier?: string,
): string | undefined {
  const base = resolveOrgScopedBaseIdentity(identifiers, emailIdentifier)
  const orgIdentifier = findIdentifier(identifiers, 'org:')
  if (base === undefined) {
    return orgIdentifier
  }
  if (orgIdentifier === undefined) {
    return base
  }
  return `${base}|${orgIdentifier}`
}

function resolveBaseIdentityKey(
  identifiers: string[],
  emailIdentifier?: string,
): string | undefined {
  const accountIdentifier = findIdentifier(identifiers, 'account:')
  if (accountIdentifier !== undefined) {
    return accountIdentifier
  }
  if (emailIdentifier !== undefined) {
    return emailIdentifier
  }
  return findIdentifier(identifiers, 'project:')
}

function resolveProviderCredentialIdentityKey(
  provider: string,
  identifiers: string[],
): string | undefined {
  const emailIdentifier = findIdentifier(identifiers, 'email:')
  if (ORG_SCOPED_PROVIDERS[provider] === true) {
    return resolveOrgScopedIdentityKey(identifiers, emailIdentifier)
  }
  return resolveBaseIdentityKey(identifiers, emailIdentifier)
}

function resolveCredentialIdentityKey(
  provider: string,
  credential: AuthCredential,
): string | undefined {
  if (credential.type === 'api_key') {
    return undefined
  }
  return resolveProviderCredentialIdentityKey(
    provider,
    extractOAuthCredentialIdentifiers(credential),
  )
}

function credentialKeyFingerprint(key: string): string {
  return `key:${createHash('sha256').update(key).digest('hex').slice(0, 16)}`
}

function credentialAccountKey(provider: string, credential: AuthCredential): string {
  const identity = resolveCredentialIdentityKey(provider, credential)
  if (identity !== undefined) {
    return identity
  }
  if (credential.type === 'api_key') {
    return credentialKeyFingerprint(credential.key)
  }
  return credential.type
}

export {
  baseIdentifiers,
  credentialAccountKey,
  extractOAuthCredentialIdentifiers,
  findIdentifier,
  normalizeIdentityKey,
  resolveCredentialIdentityKey,
  resolveProviderCredentialIdentityKey,
  ORG_SCOPED_PROVIDERS,
}
