/* oxlint-disable import/no-nodejs-modules -- test cleanup runs on local Node */
import { rm } from 'node:fs/promises'

import { user } from '@moko/db/schema/auth'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'

import {
  callPrivateData,
  callSignOut,
  exchangeCode,
  mintHandoffCode,
  signInAndExchange,
} from './flow'
import type { Harness } from './harness'
import {
  expireHandoffCode,
  installGitHubUser,
  newChallenge,
  restoreFetch,
  rpcPayload,
  setupHarness,
} from './harness'

async function rejectsAnonymousAdmitsBearer({ app }: Harness): Promise<void> {
  const token = await signInAndExchange(app)

  const anonymous = await callPrivateData(app)
  expect(anonymous.status).toBe(401)

  const authenticated = await callPrivateData(app, token)
  expect(authenticated.status).toBe(200)
  const payload = await rpcPayload(authenticated)
  expect(payload).toMatchObject({
    message: 'This is private',
    user: { email: 'octocat@example.com' },
  })
}

async function happyPath({ app }: Harness): Promise<void> {
  installGitHubUser({
    profile: {
      id: 2,
      login: 'happy-path',
      name: 'Happy Path',
      email: 'happy@example.com',
      avatar_url: 'https://avatars.example.com/happy.png',
    },
    emails: [{ email: 'happy@example.com', primary: true, verified: true }],
  })

  const { verifier, challenge } = await newChallenge()
  const { code } = await mintHandoffCode(app, challenge)
  const exchange = await exchangeCode(app, code, verifier)
  expect(exchange.status).toBe(200)
  // Test boundary: the exchange endpoint contract is `{ token: string }`.
  const body = (await exchange.json()) as { token: string }

  const rpc = await callPrivateData(app, body.token)
  expect(rpc.status).toBe(200)
  const payload = await rpcPayload(rpc)
  expect(payload).toMatchObject({ user: { email: 'happy@example.com' } })
}

async function rejectsWrongVerifier({ app }: Harness): Promise<void> {
  installGitHubUser({
    profile: { id: 3, login: 'wrong-verifier', email: 'wrong-verifier@example.com' },
    emails: [{ email: 'wrong-verifier@example.com', primary: true, verified: true }],
  })

  const { challenge } = await newChallenge()
  const { code } = await mintHandoffCode(app, challenge)
  const wrongVerifier = await exchangeCode(app, code, 'wrong-verifier-wrong-verifier-wrong-ver!')
  expect(wrongVerifier.status).toBe(400)
}

async function rejectsExpiredCode(harness: Harness): Promise<void> {
  installGitHubUser({
    profile: { id: 4, login: 'expired-code', email: 'expired-code@example.com' },
    emails: [{ email: 'expired-code@example.com', primary: true, verified: true }],
  })

  const { verifier, challenge } = await newChallenge()
  const { code } = await mintHandoffCode(harness.app, challenge)

  // Age the code out directly in the real database; the exchange itself is
  // still exercised at the HTTP boundary.
  await expireHandoffCode(harness, code)

  const expired = await exchangeCode(harness.app, code, verifier)
  expect(expired.status).toBe(400)
}

async function rejectsReusedCode({ app }: Harness): Promise<void> {
  installGitHubUser({
    profile: { id: 5, login: 'reused-code', email: 'reused-code@example.com' },
    emails: [{ email: 'reused-code@example.com', primary: true, verified: true }],
  })

  const { verifier, challenge } = await newChallenge()
  const { code } = await mintHandoffCode(app, challenge)

  const first = await exchangeCode(app, code, verifier)
  expect(first.status).toBe(200)
  const second = await exchangeCode(app, code, verifier)
  expect(second.status).toBe(400)
}

async function resolvesPrivateEmail({ services, app }: Harness): Promise<void> {
  installGitHubUser({
    profile: {
      id: 6,
      login: 'private-email',
      name: 'Private Email',
      // oxlint-disable-next-line unicorn/no-null -- GitHub sends an explicit null email for hidden addresses
      email: null,
      avatar_url: 'https://avatars.example.com/private.png',
    },
    emails: [
      { email: 'private@example.com', primary: true, verified: true },
      { email: 'old@example.com', primary: false, verified: false },
    ],
  })

  const token = await signInAndExchange(app)
  expect(token).toBeTruthy()

  const rows = await services.db.select().from(user)
  const privateUser = rows.find((row) => row.email === 'private@example.com')
  expect(privateUser).toMatchObject({ name: 'Private Email', emailVerified: true })
}

async function signOutInvalidatesSession({ app }: Harness): Promise<void> {
  installGitHubUser({
    profile: { id: 7, login: 'sign-out', email: 'sign-out@example.com' },
    emails: [{ email: 'sign-out@example.com', primary: true, verified: true }],
  })

  const token = await signInAndExchange(app)

  const before = await callPrivateData(app, token)
  expect(before.status).toBe(200)

  const signOut = await callSignOut(app, token)
  expect(signOut.status).toBe(200)

  const after = await callPrivateData(app, token)
  expect(after.status).toBe(401)
}

describe('auth handoff integration (HTTP boundary)', () => {
  const harness = {} as Harness

  beforeAll(async () => {
    await setupHarness(harness)
  })

  afterAll(async () => {
    restoreFetch()
    await harness.rawDb.close()
    await rm(harness.dir, { recursive: true, force: true })
  })

  it('rejects anonymous calls to protected procedures and admits bearer tokens', () =>
    rejectsAnonymousAdmitsBearer(harness))
  it('runs the full happy path from sign-in URL to authenticated procedure', () =>
    happyPath(harness))
  it('rejects exchange with the wrong PKCE verifier', () => rejectsWrongVerifier(harness))
  it('rejects an expired handoff code without waiting for the TTL', () =>
    rejectsExpiredCode(harness))
  it('rejects reuse of an already-exchanged code', () => rejectsReusedCode(harness))
  it('resolves a private-email GitHub user to their primary verified email', () =>
    resolvesPrivateEmail(harness))
  it('sign-out invalidates the session for subsequent calls', () =>
    signOutInvalidatesSession(harness))
})
