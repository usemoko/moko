import { resolveCredentialIdentityKey } from '@moko/agent-auth'
import type { StoredAuthCredential } from '@moko/agent-auth'

import type { ProviderAccount, SessionContext } from './session-types.js'

/**
 * The public account key: the credential's identity key (`email:…|org:…`),
 * or the credential type for identity-less accounts. Stable across restarts
 * and secret-free — safe to expose to the gui.
 *
 * @param {StoredAuthCredential} row - the stored account row.
 * @returns {string} the public account key.
 */
function accountKeyOf(row: StoredAuthCredential): string {
  return resolveCredentialIdentityKey(row.provider, row.credential) ?? row.credential.type
}

function toProviderAccount(row: StoredAuthCredential): ProviderAccount {
  const { credential } = row
  if (credential.type === 'api_key') {
    return { provider: row.provider, type: 'api_key', key: accountKeyOf(row) }
  }
  return {
    provider: row.provider,
    type: 'oauth',
    key: accountKeyOf(row),
    ...(credential.email ? { email: credential.email } : {}),
    ...(credential.orgName ? { orgName: credential.orgName } : {}),
  }
}

// The active account row for a public account key.
function findAccountRow(
  ctx: SessionContext,
  provider: string,
  account: string,
): StoredAuthCredential | undefined {
  return ctx.credentialStore
    .listAuthCredentials(provider)
    .find((row) => accountKeyOf(row) === account)
}

// Whether the row is still active after a failed refresh: a definitive
// failure soft-disables it, transient failures leave it active.
function stillActive(ctx: SessionContext, row: StoredAuthCredential): boolean {
  return ctx.credentialStore
    .listAuthCredentials(row.provider)
    .some((candidate) => candidate.id === row.id)
}

// The oauth row from a login upsert; throws when the login stored no account.
function storedOauthRow(rows: StoredAuthCredential[]): StoredAuthCredential {
  const stored = rows.find((row) => row.credential.type === 'oauth')
  if (!stored) {
    throw new Error('Login did not produce a stored provider account')
  }
  return stored
}

// Active (not disabled) provider accounts, secret-free.
function listAccounts(ctx: SessionContext): Promise<ProviderAccount[]> {
  return Promise.resolve(
    ctx.credentialStore.listAuthCredentials().map((row) => toProviderAccount(row)),
  )
}

export {
  accountKeyOf,
  findAccountRow,
  listAccounts,
  stillActive,
  storedOauthRow,
  toProviderAccount,
}
