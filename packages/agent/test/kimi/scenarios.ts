/**
 * Scenario drivers for the Kimi device-code login and picker catalog
 * suites (spec #21, ticket #28), on top of kimi-harness.ts's fixture
 * lifecycle and kimi-helpers.ts's mocked endpoints.
 */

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

/** The device id file the sidecar writes next to the credential store. */
const KIMI_DEVICE_ID_FILENAME = 'kimi-device-id'

/**
 * Opens the Kimi login SSE stream, expecting the 200 event-stream response.
 *
 * @param {AgentApp} app - the in-process app.
 * @returns {Promise<AsyncGenerator<SseEvent>>} the parsed event stream.
 */
async function startKimiLogin(app: AgentApp): Promise<AsyncGenerator<SseEvent>> {
  const { response, events } = await startLoginStream(app, KIMI)
  expectSseOk(response)
  return events
}

/**
 * Asserts the `device_code` event carries the canned user code and the
 * verification URI.
 *
 * @param {AsyncGenerator<SseEvent>} events - the login event stream.
 * @returns {Promise<void>}
 */
async function expectDeviceCode(events: AsyncGenerator<SseEvent>): Promise<void> {
  const deviceCode = await expectEvent(events, 'device_code')
  const { userCode, verificationUri } = JSON.parse(deviceCode.data) as {
    userCode: string
    verificationUri: string
  }
  expect(userCode).toBe('WDAB-CDEX')
  expect(verificationUri).toContain('https://auth.kimi.com/device')
}

/**
 * Asserts the login completes with the Kimi OAuth account `key` and that
 * `/auth/status` reports it as the only account with the default k3
 * selection.
 *
 * @param {AgentApp} app - the in-process app.
 * @param {AsyncGenerator<SseEvent>} events - the login event stream.
 * @param {string} key - the expected account key.
 * @returns {Promise<void>}
 */
async function expectKimiLoginAccount(
  app: AgentApp,
  events: AsyncGenerator<SseEvent>,
  key: string,
): Promise<void> {
  const account = { provider: KIMI, type: 'oauth', key, groundingEligible: false }
  await expectDoneAccount(events, account)
  await expectAccounts(app, [account], { provider: KIMI, account: key, model: 'k3' })
}

/**
 * Asserts the vendored fingerprint headers rode on every recorded Kimi auth
 * request (device authorization + token polls) and returns the device id
 * they carried.
 *
 * @param {KimiCalls} calls - the live recorded requests.
 * @returns {string} the device id from the fingerprint headers.
 */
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

/**
 * Asserts the device authorization used the vendored client id and the
 * first poll used the RFC 8628 device-code grant.
 *
 * @param {KimiCalls} calls - the live recorded requests.
 * @returns {void}
 */
function expectDeviceCodeGrant(calls: KimiCalls): void {
  const [authorization] = calls.deviceAuthorizations
  expect(authorization?.body.client_id).toBe(KIMI_CLIENT_ID)
  const [firstPoll] = calls.tokens
  expect(firstPoll?.body.grant_type).toBe('urn:ietf:params:oauth:grant-type:device_code')
}

/**
 * Asserts the device id persisted next to the credential store matches the
 * id the fingerprint headers carried.
 *
 * @param {string} deviceId - the device id from the recorded requests.
 * @returns {Promise<void>}
 */
async function expectPersistedDeviceId(deviceId: string): Promise<void> {
  const path = join(dirname(tempPath()), KIMI_DEVICE_ID_FILENAME)
  const raw = await readFile(path, 'utf8')
  expect(raw.trim()).toBe(deviceId)
}

/**
 * Asserts the vendored fingerprint headers rode on every recorded Kimi auth
 * request, that the authorization used the vendored client id and the
 * device-code grant, and that the device id in the headers is the one
 * persisted next to the store.
 *
 * @param {KimiCalls} calls - the live recorded requests.
 * @returns {Promise<void>}
 */
async function expectFingerprintedDeviceLogin(calls: KimiCalls): Promise<void> {
  const deviceId = expectFingerprintedAuthRequests(calls)
  expectDeviceCodeGrant(calls)
  await expectPersistedDeviceId(deviceId)
}

/**
 * Asserts the picker catalog has no Kimi entry before any account connects.
 *
 * @returns {Promise<void>}
 */
async function expectCatalogEmpty(): Promise<void> {
  const store = trackedStore(tempPath())
  expect(await pickerCatalog(appOver(store))).toEqual([])
}

/**
 * Asserts connecting a Kimi account makes the picker catalog list the kimi
 * provider with the k3 chat model.
 *
 * @returns {Promise<AuthCredentialStore>} the seeded store, for sign-out.
 */
async function expectCatalogWithKimi(): Promise<AuthCredentialStore> {
  const store = trackedStore(tempPath())
  store.upsertAuthCredential(KIMI, kimiAccount())
  const catalog = await pickerCatalog(appOver(store))
  expect(catalog.map((entry) => entry.provider)).toEqual([KIMI])
  const [entry] = catalog
  expect(entry?.models.map((model) => model.id)).toContain('k3')
  return store
}

/**
 * Asserts signing out removes the kimi provider from the picker catalog
 * again.
 *
 * @param {AuthCredentialStore} store - the seeded store.
 * @returns {Promise<void>}
 */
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
