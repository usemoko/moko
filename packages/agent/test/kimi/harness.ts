/**
 * Shared harness for the Kimi provider suites (spec #21, ticket #28): the
 * temp credential-store lifecycle, the seeded Kimi account fixture, and
 * app construction over a store. One module instance per suite file, so
 * the module-level state below is per-file.
 */

import type { AuthCredentialStore } from '@moko/agent-auth'
import { createCredentialStore } from '@moko/agent-auth'
import { afterEach, vi } from 'vite-plus/test'

import { createAgentServer } from '../../src/index'
import type { AgentApp } from '../../src/index'
import { createSession } from '../../src/session'
import { createTempCredentialStore } from '../helpers'
import type { TempCredentialStore } from '../helpers'
import type { SeedOAuthCredential } from '../selection/harness'

/** The Kimi coding provider id. */
const KIMI = 'kimi-coding'

const stores: AuthCredentialStore[] = []
let temp = undefined as TempCredentialStore | undefined

/**
 * Registers the suite cleanup: unstubs fetch, then closes every tracked
 * credential-store handle and removes the temp store. Call once at the top
 * of a suite.
 *
 * @returns {void}
 */
function useKimiTempStore(): void {
  afterEach(async () => {
    vi.unstubAllGlobals()
    await temp?.cleanup(stores.splice(0))
    temp = undefined
  })
}

/**
 * Points the credential store at a fresh temp file.
 *
 * @param {string} suffix - the temp file suffix (one per test, for logs).
 * @returns {Promise<void>} resolves once the temp file exists.
 */
async function freshKimiTempStore(suffix: string): Promise<void> {
  temp = await createTempCredentialStore({ suffix })
}

/**
 * The current temp store's file path ('' before `freshKimiTempStore`).
 *
 * @returns {string} the credential store path.
 */
function tempPath(): string {
  return temp?.path ?? ''
}

/**
 * An unexpired identity-less Kimi OAuth row payload.
 *
 * @param {string} [access] - the access token to seed (default 'kimi-access').
 * @returns {SeedOAuthCredential} the seed payload.
 */
function kimiAccount(access = 'kimi-access'): SeedOAuthCredential {
  return { type: 'oauth', refresh: 'kimi-refresh', access, expires: Date.now() + 3_600_000 }
}

/**
 * An expired Kimi OAuth row payload (forces the refresh path before any
 * provider call).
 *
 * @param {string} access - the expired access token.
 * @param {string} refresh - the refresh token to rotate from.
 * @returns {SeedOAuthCredential} the seed payload.
 */
function expiredKimiAccount(access: string, refresh: string): SeedOAuthCredential {
  return { type: 'oauth', refresh, access, expires: Date.now() - 1000 }
}

/**
 * An app whose session reads and writes the given credential store.
 *
 * @param {AuthCredentialStore} store - the credential store.
 * @returns {AgentApp} the in-process app.
 */
function appOver(store: AuthCredentialStore): AgentApp {
  return createAgentServer({ session: createSession({ credentialStore: store }) })
}

/**
 * Creates a credential store over `path`, tracked for suite cleanup.
 *
 * @param {string} path - the credential store file path.
 * @returns {AuthCredentialStore} the tracked store.
 */
function trackedStore(path: string): AuthCredentialStore {
  const store = createCredentialStore(path)
  stores.push(store)
  return store
}

/**
 * Closes a store and drops it from cleanup tracking, so the suite cleanup
 * never double-closes the handle.
 *
 * @param {AuthCredentialStore} store - the store to close and untrack.
 * @returns {void}
 */
function closeAndUntrack(store: AuthCredentialStore): void {
  store.close()
  stores.splice(stores.indexOf(store), 1)
}

/**
 * Seeds one Kimi account into a fresh tracked store over the temp file.
 *
 * @param {SeedOAuthCredential} credential - the row payload to upsert.
 * @returns {AuthCredentialStore} the seeded tracked store.
 */
function storeWithKimiAccount(credential: SeedOAuthCredential): AuthCredentialStore {
  const store = trackedStore(tempPath())
  store.upsertAuthCredential(KIMI, credential)
  return store
}

/**
 * Seeds one Kimi account over the temp store using a short-lived untracked
 * handle; the account persists for every later handle over the same file.
 *
 * @param {SeedOAuthCredential} [credential] - the row payload (default a
 *   fresh `kimiAccount`).
 * @returns {void}
 */
function seedKimiAccount(credential: SeedOAuthCredential = kimiAccount()): void {
  const store = createCredentialStore(tempPath())
  store.upsertAuthCredential(KIMI, credential)
  store.close()
}

export {
  appOver,
  closeAndUntrack,
  expiredKimiAccount,
  freshKimiTempStore,
  KIMI,
  kimiAccount,
  seedKimiAccount,
  storeWithKimiAccount,
  tempPath,
  trackedStore,
  useKimiTempStore,
}
