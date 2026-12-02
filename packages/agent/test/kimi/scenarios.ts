import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { expect } from 'vite-plus/test'

import type { AgentApp } from '../../src/index'
import { expectAccounts, postJson } from '../helpers'
import { pickerCatalog } from '../selection/harness'
import { expectDoneAccount, expectEvent, expectSseOk, startLoginStream } from '../sse'
import type { SseEvent } from '../sse'
import { appOver, KIMI, kimiAccount, tempPath, trackedStore } from './harness'
import type { AuthCredentialStore } from './harness'
import { expectKimiFingerprintHeaders, KIMI_CLIENT_ID } from './helpers'
import type { KimiCalls } from './helpers'

const KIMI_DEVICE_ID_FILENAME = 'kimi-device-id'

async function startKimiLogin(app: AgentApp): Promise<AsyncGenerator<SseEvent>> {
  const { response, events } = await startLoginStream(app, KIMI)
  expectSseOk(response)
  return events
}

async function expectDeviceCode(events: AsyncGenerator<SseEvent>): Promise<void> {
  const deviceCode = await expectEvent(events, 'device_code')
  const { userCode, verificationUri } = JSON.parse(deviceCode.data) as {
    userCode: string
    verificationUri: string
  }
  expect(userCode).toBe('WDAB-CDEX')
  expect(verificationUri).toContain('https://auth.kimi.com/device')
}

async function expectKimiLoginAccount(
  app: AgentApp,
  events: AsyncGenerator<SseEvent>,
  key: string,
): Promise<void> {
  const account = { provider: KIMI, type: 'oauth', key, groundingEligible: false }
  await expectDoneAccount(events, account)
  await expectAccounts(app, [account], { provider: KIMI, account: key, model: 'k3' })
}

function expectFingerprintedAuthRequests(calls: KimiCalls): string {
  expect(calls.deviceAuthorizations).toHaveLength(1)
  expect(calls.tokens.length).toBeGreaterThanOrEqual(2)
  let deviceId = ''
  for (const record of calls.deviceAuthorizations) {
    deviceId = expectKimiFingerprintHeaders(record)
  }
  for (const record of calls.tokens) {
    expectKimiFingerprintHeaders(record)
  }
  return deviceId
}

function expectDeviceCodeGrant(calls: KimiCalls): void {
  const [authorization] = calls.deviceAuthorizations
  expect(authorization?.body.client_id).toBe(KIMI_CLIENT_ID)
  const [firstPoll] = calls.tokens
  expect(firstPoll?.body.grant_type).toBe('urn:ietf:params:oauth:grant-type:device_code')
}

async function expectPersistedDeviceId(deviceId: string): Promise<void> {
  const path = join(dirname(tempPath()), KIMI_DEVICE_ID_FILENAME)
  const raw = await readFile(path, 'utf8')
  expect(raw.trim()).toBe(deviceId)
}

async function expectFingerprintedDeviceLogin(calls: KimiCalls): Promise<void> {
  const deviceId = expectFingerprintedAuthRequests(calls)
  expectDeviceCodeGrant(calls)
  await expectPersistedDeviceId(deviceId)
}

async function expectCatalogEmpty(): Promise<void> {
  const store = trackedStore(tempPath())
  expect(await pickerCatalog(appOver(store))).toEqual([])
}

async function expectCatalogWithKimi(): Promise<AuthCredentialStore> {
  const store = trackedStore(tempPath())
  store.upsertAuthCredential(KIMI, kimiAccount())
  const catalog = await pickerCatalog(appOver(store))
  expect(catalog.map((entry) => entry.provider)).toEqual([KIMI])
  const [entry] = catalog
  expect(entry?.models.map((model) => model.id)).toContain('k3')
  return store
}

async function expectCatalogCleared(store: AuthCredentialStore): Promise<void> {
  const logout = await postJson(appOver(store), '/auth/logout', { provider: KIMI })
  expect(logout.status).toBe(204)
  expect(await pickerCatalog(appOver(store))).toEqual([])
}

export {
  expectCatalogCleared,
  expectCatalogEmpty,
  expectCatalogWithKimi,
  expectDeviceCode,
  expectFingerprintedDeviceLogin,
  expectKimiLoginAccount,
  startKimiLogin,
}
