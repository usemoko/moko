import type { AuthCredentialStore } from '@moko/agent-auth'
import { createCredentialStore } from '@moko/agent-auth'
import { afterEach, vi } from 'vite-plus/test'

import { createAgentServer } from '../../src/index'
import type { AgentApp } from '../../src/index'
import { createSession } from '../../src/session'
import { createTempCredentialStore } from '../helpers'
import type { TempCredentialStore } from '../helpers'
import type { SeedOAuthCredential } from '../selection/harness'

const KIMI = 'kimi-coding'

const stores: AuthCredentialStore[] = []
let temp = undefined as TempCredentialStore | undefined

function useKimiTempStore(): void {
  afterEach(async () => {
    vi.unstubAllGlobals()
    await temp?.cleanup(stores.splice(0))
    temp = undefined
  })
}

async function freshKimiTempStore(suffix: string): Promise<void> {
  temp = await createTempCredentialStore({ suffix })
}

function tempPath(): string {
  return temp?.path ?? ''
}

function kimiAccount(access = 'kimi-access'): SeedOAuthCredential {
  return { type: 'oauth', refresh: 'kimi-refresh', access, expires: Date.now() + 3_600_000 }
}

function expiredKimiAccount(access: string, refresh: string): SeedOAuthCredential {
  return { type: 'oauth', refresh, access, expires: Date.now() - 1000 }
}

function appOver(store: AuthCredentialStore): AgentApp {
  return createAgentServer({ session: createSession({ credentialStore: store }) })
}

function trackedStore(path: string): AuthCredentialStore {
  const store = createCredentialStore(path)
  stores.push(store)
  return store
}

function closeAndUntrack(store: AuthCredentialStore): void {
  store.close()
  stores.splice(stores.indexOf(store), 1)
}

function storeWithKimiAccount(credential: SeedOAuthCredential): AuthCredentialStore {
  const store = trackedStore(tempPath())
  store.upsertAuthCredential(KIMI, credential)
  return store
}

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
