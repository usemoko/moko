import {
  ANTHROPIC_OAUTH_GRANT_TTL_MS,
  applyAnthropicIdentity,
  fetchAnthropicBootstrapIdentity,
  matchesReplacementCredential,
  resolveCredentialIdentityKey,
} from '@moko/agent-auth'
import type { FetchLike, OAuthCredential } from '@moko/agent-auth'
import { describe, expect, it } from 'vite-plus/test'

/**
 * Identity-hook unit tests against recorded provider payloads (the
 * substantive vendored logic): the Anthropic bootstrap capture and the
 * `email|org` identity-key resolution/matching rules.
 */

// Recorded shape of https://api.anthropic.com/api/claude_cli/bootstrap.
const RECORDED_BOOTSTRAP_PAYLOAD = {
  oauth_account: {
    account_uuid: 'b3d4...uuid',
    account_email: 'Ada@Example.com ',
    organization_uuid: '7c9e...uuid',
    organization_name: 'Example Org',
  },
}

/** A stub fetch returning the recorded bootstrap payload, recording the call. */
function stubFetch(recording: { url: string; init?: RequestInit }[]): FetchLike {
  return (url, init) => {
    recording.push({ url, init })
    return Promise.resolve(Response.json(RECORDED_BOOTSTRAP_PAYLOAD))
  }
}

function oauth(overrides: Partial<OAuthCredential> = {}): OAuthCredential {
  return {
    type: 'oauth',
    refresh: 'refresh-1',
    access: 'access-1',
    expires: Date.now() + 3_600_000,
    ...overrides,
  }
}

describe('fetchAnthropicBootstrapIdentity', () => {
  it('extracts the account/org slice from the recorded payload', async () => {
    const calls: { url: string; init?: RequestInit }[] = []
    const identity = await fetchAnthropicBootstrapIdentity('access-1', stubFetch(calls))

    expect(identity).toEqual({
      accountId: 'b3d4...uuid',
      // The hook stores the provider-verbatim value; the store's identity key
      // normalization (trim + lower-case) applies at key time, not here.
      email: 'Ada@Example.com ',
      orgId: '7c9e...uuid',
      orgName: 'Example Org',
    })

    const [call] = calls
    expect(call?.url).toContain(
      'https://api.anthropic.com/api/claude_cli/bootstrap?entrypoint=cli&model=',
    )
    const headers = new Headers(call?.init?.headers)
    expect(headers.get('authorization')).toBe('Bearer access-1')
    expect(headers.get('anthropic-beta')).toBe('oauth-2025-04-20')
    expect(headers.get('user-agent')).toContain('claude-code/')
    expect(call?.init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('throws on a non-ok bootstrap response', async () => {
    const failing: FetchLike = () =>
      Promise.resolve(
        new Response('nope', { status: 401, headers: { 'content-type': 'text/plain' } }),
      )
    await expect(fetchAnthropicBootstrapIdentity('access-1', failing)).rejects.toThrow('status=401')
  })
})

describe('applyAnthropicIdentity', () => {
  it('fills account and org identity at login when the token omitted it', async () => {
    const calls: { url: string; init?: RequestInit }[] = []
    const withIdentity = await applyAnthropicIdentity(oauth(), 'login', stubFetch(calls))

    expect(withIdentity).toMatchObject({
      accountId: 'b3d4...uuid',
      email: 'Ada@Example.com',
      orgId: '7c9e...uuid',
      orgName: 'Example Org',
    })
    expect(calls).toHaveLength(1)
  })

  it('skips the bootstrap call when identity is already complete', async () => {
    const calls: { url: string; init?: RequestInit }[] = []
    const complete = oauth({
      accountId: 'existing',
      email: 'existing@example.com',
      orgId: 'existing-org',
    })
    const result = await applyAnthropicIdentity(complete, 'login', stubFetch(calls))
    expect(result).toBe(complete)
    expect(calls).toHaveLength(0)
  })

  it('never captures org identity during refresh', async () => {
    const calls: { url: string; init?: RequestInit }[] = []
    const stored = oauth({ email: 'me@example.com', orgId: 'stored-org', orgName: 'Stored Org' })
    const refreshed = await applyAnthropicIdentity(stored, 'refresh', stubFetch(calls))

    // The stored org carries forward; the bootstrap org is NOT applied.
    expect(refreshed).toMatchObject({ orgId: 'stored-org', orgName: 'Stored Org' })
    expect(calls).toHaveLength(0) // email already present → no bootstrap call needed
  })

  it('fills account identity but never org at refresh', async () => {
    const calls: { url: string; init?: RequestInit }[] = []
    const stored = oauth()
    const refreshed = await applyAnthropicIdentity(stored, 'refresh', stubFetch(calls))

    // Identity-less stored credential: refresh recovers account/email but
    // deliberately does not capture org (re-keying on refresh is avoided).
    expect(calls).toHaveLength(1)
    expect(refreshed).toMatchObject({
      accountId: 'b3d4...uuid',
      // The applied email is trimmed; the raw fetch stays provider-verbatim.
      email: 'Ada@Example.com',
    })
    expect(refreshed.orgId).toBeUndefined()
    expect(refreshed.orgName).toBeUndefined()
  })

  it('returns the input unchanged when the bootstrap call fails', async () => {
    const failing: FetchLike = () => Promise.reject(new Error('network down'))
    const credential = oauth()
    const result = await applyAnthropicIdentity(credential, 'login', failing)
    expect(result).toBe(credential)
    expect(result.accountId).toBeUndefined()
  })
})

describe('resolveCredentialIdentityKey', () => {
  it('scopes anthropic identity by org on the base identity', () => {
    expect(
      resolveCredentialIdentityKey('anthropic', oauth({ email: 'Me@Example.com', orgId: 'org-1' })),
    ).toBe('email:me@example.com|org:org-1')
  })

  it('falls back to account then org alone for anthropic', () => {
    expect(resolveCredentialIdentityKey('anthropic', oauth({ accountId: 'acc-1' }))).toBe(
      'account:acc-1',
    )
    expect(resolveCredentialIdentityKey('anthropic', oauth({ orgId: 'org-1' }))).toBe('org:org-1')
  })

  it('prefers account over email for non-org-scoped providers', () => {
    expect(
      resolveCredentialIdentityKey(
        'kimi-coding',
        oauth({ email: 'me@example.com', accountId: 'acc-1' }),
      ),
    ).toBe('account:acc-1')
  })

  it('is null for api keys and identity-less oauth', () => {
    expect(resolveCredentialIdentityKey('anthropic', { type: 'api_key', key: 'sk-1' })).toBeNull()
    expect(resolveCredentialIdentityKey('anthropic', oauth())).toBeNull()
  })
})

describe('matchesReplacementCredential', () => {
  it('api keys match only on exact key equality', () => {
    const existing = { type: 'api_key' as const, key: 'sk-1' }
    expect(
      matchesReplacementCredential('anthropic', existing, null, { type: 'api_key', key: 'sk-1' }),
    ).toBe(true)
    expect(
      matchesReplacementCredential('anthropic', existing, null, { type: 'api_key', key: 'sk-2' }),
    ).toBe(false)
  })

  it('oauth matches on equal identity keys only', () => {
    const existing = oauth({ email: 'me@example.com', orgId: 'org-1' })
    const key = 'email:me@example.com|org:org-1'
    expect(
      matchesReplacementCredential(
        'anthropic',
        existing,
        key,
        oauth({ email: 'me@example.com', orgId: 'org-1' }),
      ),
    ).toBe(true)
    expect(
      matchesReplacementCredential(
        'anthropic',
        existing,
        key,
        oauth({ email: 'me@example.com', orgId: 'org-2' }),
      ),
    ).toBe(false)
    // A base identifier that merely repeats the org id claims nothing.
    expect(
      matchesReplacementCredential(
        'anthropic',
        existing,
        key,
        oauth({ email: 'me@example.com', accountId: 'org-1', orgId: 'org-1' }),
      ),
    ).toBe(false)
  })

  it('types must match', () => {
    expect(
      matchesReplacementCredential('anthropic', { type: 'api_key', key: 'sk-1' }, null, oauth()),
    ).toBe(false)
  })
})

describe('grant TTL constant', () => {
  it('is 30 days (the Anthropic monthly re-login heuristic)', () => {
    expect(ANTHROPIC_OAUTH_GRANT_TTL_MS).toBe(30 * 24 * 60 * 60 * 1000)
  })
})
