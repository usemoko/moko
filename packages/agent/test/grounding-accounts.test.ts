/**
 * Account groundingEligible status seam (#97).
 */

import { createCredentialStore } from '@moko/agent-auth'
import type { AuthCredentialStore } from '@moko/agent-auth'
import type { ProviderAccount } from '@moko/agent-contract'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { createAgentServer } from '../src/index'
import type { AgentApp } from '../src/index'
import { createSession } from '../src/session'
import { markAccountGroundingIneligible } from '../src/session/accounts'
import { createTempCredentialStore } from './helpers'
import type { TempCredentialStore } from './helpers'

let temp = undefined as TempCredentialStore | undefined
const stores: AuthCredentialStore[] = []

afterEach(async () => {
  await temp?.cleanup(stores.splice(0))
  temp = undefined
})

async function sessionWithStore(): Promise<{
  store: AuthCredentialStore
  listAccounts: () => Promise<ProviderAccount[]>
  app: AgentApp
}> {
  temp = await createTempCredentialStore({ suffix: 'moko-grounding-' })
  const store = createCredentialStore(temp.path)
  stores.push(store)
  const session = createSession({ credentialStore: store })
  const app = createAgentServer({ session })
  return {
    store,
    listAccounts: () => session.listAccounts() as Promise<ProviderAccount[]>,
    app,
  }
}

function seedEligibleMix(store: AuthCredentialStore): void {
  store.upsertAuthCredential('openai', {
    type: 'oauth',
    refresh: 'r',
    access: 'a',
    expires: Date.now() + 60_000,
    email: 'siwc@example.com',
  })
  store.upsertAuthCredential('openai', {
    type: 'api_key',
    key: 'sk-platform-openai',
    source: 'login',
  })
  store.upsertAuthCredential('kimi-coding', {
    type: 'api_key',
    key: 'sk-kimi-coding',
    source: 'login',
  })
  store.upsertAuthCredential('kimi-coding', {
    type: 'oauth',
    refresh: 'r',
    access: 'a',
    expires: Date.now() + 60_000,
    email: 'kimi@example.com',
  })
  store.upsertAuthCredential('anthropic', {
    type: 'oauth',
    refresh: 'r',
    access: 'a',
    expires: Date.now() + 60_000,
    email: 'claude@example.com',
    orgName: 'Org',
  })
}

function byKind(
  accounts: ProviderAccount[],
  provider: string,
  credentialType: string,
): ProviderAccount[] {
  return accounts.filter(
    (account) => account.provider === provider && account.type === credentialType,
  )
}

function assertEligibleFlags(accounts: ProviderAccount[]): void {
  expect(byKind(accounts, 'openai', 'oauth').every((account) => account.groundingEligible)).toBe(
    true,
  )
  expect(byKind(accounts, 'openai', 'api_key').every((account) => !account.groundingEligible)).toBe(
    true,
  )
  expect(
    byKind(accounts, 'kimi-coding', 'api_key').every((account) => account.groundingEligible),
  ).toBe(true)
  expect(
    byKind(accounts, 'kimi-coding', 'oauth').every((account) => !account.groundingEligible),
  ).toBe(true)
  expect(
    byKind(accounts, 'anthropic', 'oauth').every((account) => !account.groundingEligible),
  ).toBe(true)
}

async function assertStatusWire(app: AgentApp): Promise<void> {
  const status = await app.request('http://127.0.0.1/auth/status')
  expect(status.status).toBe(200)
  const body = (await status.json()) as { accounts: ProviderAccount[] }
  expect(body.accounts.every((account) => typeof account.groundingEligible === 'boolean')).toBe(
    true,
  )
  expect(
    body.accounts.some(
      (account) =>
        account.provider === 'openai' && account.type === 'oauth' && account.groundingEligible,
    ),
  ).toBe(true)
  expect(
    body.accounts.some(
      (account) =>
        account.provider === 'kimi-coding' &&
        account.type === 'api_key' &&
        account.groundingEligible,
    ),
  ).toBe(true)
}

async function caseEligibleFlags(): Promise<void> {
  const { store, listAccounts, app } = await sessionWithStore()
  seedEligibleMix(store)
  assertEligibleFlags(await listAccounts())
  await assertStatusWire(app)
}

async function caseMarkIneligible(): Promise<void> {
  const { store, listAccounts } = await sessionWithStore()
  store.upsertAuthCredential('openai', {
    type: 'oauth',
    refresh: 'r',
    access: 'a',
    expires: Date.now() + 60_000,
    email: 'blocked@example.com',
  })
  const [before] = await listAccounts()
  expect(before?.groundingEligible).toBe(true)
  markAccountGroundingIneligible(store, before!.provider, before!.key)
  const [after] = await listAccounts()
  expect(after).toMatchObject({
    provider: 'openai',
    type: 'oauth',
    key: before!.key,
    groundingEligible: false,
  })
}

describe('account groundingEligible status (#97)', () => {
  it('exposes eligible flags for SIWC and Kimi Coding; other routes stay false', async () => {
    await caseEligibleFlags()
  })

  it('marks a SIWC account grounding-ineligible without removing it', async () => {
    await caseMarkIneligible()
  })
})
