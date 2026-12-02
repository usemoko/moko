import type { OAuthCredential } from '@moko/agent-auth'

function oauth(overrides: Partial<OAuthCredential> = {}): OAuthCredential {
  return {
    type: 'oauth',
    refresh: 'refresh-1',
    access: 'access-1',
    expires: Date.now() + 3_600_000,
    ...overrides,
  }
}

export { oauth }
