import {
  ANTHROPIC_OAUTH_GRANT_TTL_MS,
  applyAnthropicIdentity,
  applyCodexIdentity,
  decodeCodexJwt,
  extractCodexIdentity,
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

/**
 * A stub fetch returning the recorded bootstrap payload, recording the call.
 *
 * @param {{ url: string; init?: RequestInit }[]} recording - observed-call sink.
 * @returns {FetchLike} the stub fetch.
 */
function stubFetch(recording: { url: string; init?: RequestInit }[]): FetchLike {
  return (url, init) => {
    recording.push({ url, init })
    return Promise.resolve(Response.json(RECORDED_BOOTSTRAP_PAYLOAD))
  }
}

// A stub fetch answering with a non-ok (401) response.
const unauthorizedFetch: FetchLike = () =>
  Promise.resolve(new Response('nope', { status: 401, headers: { 'content-type': 'text/plain' } }))

// A stub fetch rejecting with a network error.
const networkDownFetch: FetchLike = () => Promise.reject(new Error('network down'))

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
    await expect(fetchAnthropicBootstrapIdentity('access-1', unauthorizedFetch)).rejects.toThrow(
      'status=401',
    )
  })
})

async function fillsIdentityAtLogin(): Promise<void> {
  const calls: { url: string; init?: RequestInit }[] = []
  const withIdentity = await applyAnthropicIdentity(oauth(), 'login', stubFetch(calls))

  expect(withIdentity).toMatchObject({
    accountId: 'b3d4...uuid',
    email: 'Ada@Example.com',
    orgId: '7c9e...uuid',
    orgName: 'Example Org',
  })
  expect(calls).toHaveLength(1)
}

async function skipsBootstrapWhenIdentityComplete(): Promise<void> {
  const calls: { url: string; init?: RequestInit }[] = []
  const complete = oauth({
    accountId: 'existing',
    email: 'existing@example.com',
    orgId: 'existing-org',
  })
  const result = await applyAnthropicIdentity(complete, 'login', stubFetch(calls))
  expect(result).toBe(complete)
  expect(calls).toHaveLength(0)
}

async function neverCapturesOrgDuringRefresh(): Promise<void> {
  const calls: { url: string; init?: RequestInit }[] = []
  const stored = oauth({ email: 'me@example.com', orgId: 'stored-org', orgName: 'Stored Org' })
  const refreshed = await applyAnthropicIdentity(stored, 'refresh', stubFetch(calls))

  // The stored org carries forward; the bootstrap org is NOT applied.
  expect(refreshed).toMatchObject({ orgId: 'stored-org', orgName: 'Stored Org' })
  // email already present → no bootstrap call needed
  expect(calls).toHaveLength(0)
}

async function fillsAccountButNotOrgAtRefresh(): Promise<void> {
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
}

async function returnsInputOnBootstrapFailure(): Promise<void> {
  const credential = oauth()
  const result = await applyAnthropicIdentity(credential, 'login', networkDownFetch)
  expect(result).toBe(credential)
  expect(result.accountId).toBeUndefined()
}

describe('applyAnthropicIdentity', () => {
  it('fills account and org identity at login when the token omitted it', fillsIdentityAtLogin)
  it(
    'skips the bootstrap call when identity is already complete',
    skipsBootstrapWhenIdentityComplete,
  )
  it('never captures org identity during refresh', neverCapturesOrgDuringRefresh)
  it('fills account identity but never org at refresh', fillsAccountButNotOrgAtRefresh)
  it('returns the input unchanged when the bootstrap call fails', returnsInputOnBootstrapFailure)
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

  it('is undefined for api keys and identity-less oauth', () => {
    expect(
      resolveCredentialIdentityKey('anthropic', { type: 'api_key', key: 'sk-1' }),
    ).toBeUndefined()
    expect(resolveCredentialIdentityKey('anthropic', oauth())).toBeUndefined()
  })
})

function matchesApiKeysOnExactKeyEquality(): void {
  const existing = { type: 'api_key' as const, key: 'sk-1' }
  expect(
    matchesReplacementCredential({
      provider: 'anthropic',
      existing,
      incoming: { type: 'api_key', key: 'sk-1' },
    }),
  ).toBe(true)
  expect(
    matchesReplacementCredential({
      provider: 'anthropic',
      existing,
      incoming: { type: 'api_key', key: 'sk-2' },
    }),
  ).toBe(false)
}

function matchesOauthOnEqualIdentityKeysOnly(): void {
  const existing = oauth({ email: 'me@example.com', orgId: 'org-1' })
  const existingIdentityKey = 'email:me@example.com|org:org-1'
  expect(
    matchesReplacementCredential({
      provider: 'anthropic',
      existing,
      existingIdentityKey,
      incoming: oauth({ email: 'me@example.com', orgId: 'org-1' }),
    }),
  ).toBe(true)
  expect(
    matchesReplacementCredential({
      provider: 'anthropic',
      existing,
      existingIdentityKey,
      incoming: oauth({ email: 'me@example.com', orgId: 'org-2' }),
    }),
  ).toBe(false)
  // A base identifier that merely repeats the org id claims nothing.
  expect(
    matchesReplacementCredential({
      provider: 'anthropic',
      existing,
      existingIdentityKey,
      incoming: oauth({ email: 'me@example.com', accountId: 'org-1', orgId: 'org-1' }),
    }),
  ).toBe(false)
}

function matchesOnlyWhenTypesMatch(): void {
  expect(
    matchesReplacementCredential({
      provider: 'anthropic',
      existing: { type: 'api_key', key: 'sk-1' },
      incoming: oauth(),
    }),
  ).toBe(false)
}

describe('matchesReplacementCredential', () => {
  it('api keys match only on exact key equality', matchesApiKeysOnExactKeyEquality)
  it('oauth matches on equal identity keys only', matchesOauthOnEqualIdentityKeysOnly)
  it('types must match', matchesOnlyWhenTypesMatch)
})

describe('grant TTL constant', () => {
  it('is 30 days (the Anthropic monthly re-login heuristic)', () => {
    expect(ANTHROPIC_OAUTH_GRANT_TTL_MS).toBe(30 * 24 * 60 * 60 * 1000)
  })
})

/**
 * Builds an unsigned JWT fixture: base64url header.payload.signature
 * segments, no signature material (the decode never verifies).
 *
 * @param {Record<string, unknown>} payload - the JWT payload claims.
 * @returns {string} the JWT string.
 */
function unsignedJwt(payload: Record<string, unknown>): string {
  const segment = (value: Record<string, unknown>): string =>
    Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${segment({ alg: 'none', typ: 'JWT' })}.${segment(payload)}.`
}

// A Codex access-token JWT as auth.openai.com issues it: the ChatGPT
// workspace/plan claims plus the profile email (padded, mixed case).
const CODEX_JWT = unsignedJwt({
  exp: 1_800_000_000,
  'https://api.openai.com/auth': {
    chatgpt_account_id: 'chatgpt-acc-1',
    chatgpt_plan_type: 'Plus',
  },
  'https://api.openai.com/profile': { email: ' Ada@Example.com ' },
})

describe('decodeCodexJwt', () => {
  it('decodes the payload segment without verifying the signature', () => {
    const payload = decodeCodexJwt(CODEX_JWT)
    expect(payload?.['https://api.openai.com/auth']).toEqual({
      chatgpt_account_id: 'chatgpt-acc-1',
      chatgpt_plan_type: 'Plus',
    })
  })

  it('returns null for malformed tokens', () => {
    expect(decodeCodexJwt('not-a-jwt')).toBeNull()
    expect(decodeCodexJwt('a.b')).toBeNull()
    expect(decodeCodexJwt(unsignedJwt({ exp: 1 }).replace(/\./gu, ''))).toBeNull()
  })
})

describe('extractCodexIdentity', () => {
  it('extracts the workspace id, the trimmed lower-cased email, and the lower-cased plan', () => {
    expect(extractCodexIdentity(CODEX_JWT)).toEqual({
      accountId: 'chatgpt-acc-1',
      email: 'ada@example.com',
      planType: 'plus',
    })
  })

  it('yields an empty slice when the token carries no claims or is undecodable', () => {
    expect(extractCodexIdentity(unsignedJwt({ exp: 1 }))).toEqual({})
    expect(extractCodexIdentity('garbage')).toEqual({})
  })
})

describe('applyCodexIdentity', () => {
  it('records the ChatGPT workspace as the org scope at login', () => {
    const credential = oauth({ access: CODEX_JWT })
    const withIdentity = applyCodexIdentity(credential, 'login')

    expect(withIdentity).toMatchObject({
      accountId: 'chatgpt-acc-1',
      email: 'ada@example.com',
      // The workspace is the subscription pool: org scope at login.
      orgId: 'chatgpt-acc-1',
      orgName: 'plus',
    })
  })

  it('keeps the pi-extracted account id and fills only the missing claims', () => {
    const credential = oauth({
      access: CODEX_JWT,
      accountId: 'pi-extracted-acc',
      email: 'stored@example.com',
    })
    const withIdentity = applyCodexIdentity(credential, 'login')

    // pi-ai's extraction wins over the decode; stored identity wins too.
    expect(withIdentity.accountId).toBe('pi-extracted-acc')
    expect(withIdentity.email).toBe('stored@example.com')
    expect(withIdentity.orgId).toBe('pi-extracted-acc')
    expect(withIdentity.orgName).toBe('plus')
  })

  it('stores the account even when the token carries no identity claims', () => {
    const credential = oauth({ access: unsignedJwt({ exp: 1 }), accountId: 'chatgpt-acc-1' })
    const withIdentity = applyCodexIdentity(credential, 'login')

    // pi-ai guarantees the workspace id (its exchange fails otherwise), so
    // the account is still fully keyed; no email/org claims are invented.
    expect(withIdentity).toMatchObject({ accountId: 'chatgpt-acc-1', orgId: 'chatgpt-acc-1' })
    expect(withIdentity.email).toBeUndefined()
    expect(withIdentity.orgName).toBeUndefined()
  })

  it('never rewrites the org scope during refresh', () => {
    const stored = oauth({
      access: CODEX_JWT,
      accountId: 'chatgpt-acc-1',
      email: 'ada@example.com',
      orgId: 'chatgpt-acc-1',
      orgName: 'plus',
    })
    // The refreshed access token reports a different plan/workspace…
    const refreshedAccess = unsignedJwt({
      'https://api.openai.com/auth': {
        chatgpt_account_id: 'other-acc',
        chatgpt_plan_type: 'Pro',
      },
      'https://api.openai.com/profile': { email: 'other@example.com' },
    })
    const refreshed = applyCodexIdentity({ ...stored, access: refreshedAccess }, 'refresh')

    // …and the refresh keeps the stored identity entirely.
    expect(refreshed).toMatchObject({
      accountId: 'other-acc',
      email: 'other@example.com',
      orgId: 'chatgpt-acc-1',
      orgName: 'plus',
    })
  })
})

describe('resolveCredentialIdentityKey (openai-codex)', () => {
  it('keys the Codex account by its stable ChatGPT workspace id', () => {
    const withIdentity = applyCodexIdentity(oauth({ access: CODEX_JWT }), 'login')
    expect(resolveCredentialIdentityKey('openai-codex', withIdentity)).toBe('account:chatgpt-acc-1')
  })
})
