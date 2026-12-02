import { createCredentialStore } from '@moko/agent-auth'
import type { AuthCredentialStore } from '@moko/agent-auth'
import { expect } from 'vite-plus/test'

import { createAgentServer } from '../../src/index'
import type { AgentApp } from '../../src/index'
import { createSession } from '../../src/session'
import { CHAT_CREDENTIAL } from '../chat/helpers'
import { createTempCredentialStore } from '../helpers'
import type { TempCredentialStore } from '../helpers'

interface SeedOAuthCredential {
  type: 'oauth'
  refresh: string
  access: string
  expires: number
  email?: string
}

interface ModelEntry {
  id: string
  name: string
}

interface ProviderModelsEntry {
  provider: string
  models: ModelEntry[]
}

interface ActiveSelectionBody {
  provider: string
  account: string
  model: string
}

interface StatusAccount {
  provider: string
  type: string
  key: string
  email?: string
}

interface AuthStatusBody {
  accounts: StatusAccount[]
  selection: ActiveSelectionBody | null
}

interface SelectionHarness {
  authStatus: (app: AgentApp) => Promise<AuthStatusBody>
  pickerCatalog: (app: AgentApp) => Promise<ProviderModelsEntry[]>
  appWithAccounts: (
    credentials?: SeedOAuthCredential[],
  ) => Promise<{ app: AgentApp; store: AuthCredentialStore }>
  /** An OAuth credential for a distinct account (identity keyed by email). */
  accountCredential: (email: string) => SeedOAuthCredential
  onlyAccountKey: (app: AgentApp) => Promise<string>
  /**
   * Simulates a sidecar restart: a brand-new session over the same
   * credential store file.
   */
  reopen: () => AgentApp
  dispose: () => Promise<void>
}

const USER_HI = 'Hi'

async function authStatus(app: AgentApp): Promise<AuthStatusBody> {
  const status = await app.request('http://127.0.0.1/auth/status')
  return (await status.json()) as AuthStatusBody
}

async function pickerCatalog(app: AgentApp): Promise<ProviderModelsEntry[]> {
  const response = await app.request('http://127.0.0.1/auth/models')
  const body = (await response.json()) as { providers: ProviderModelsEntry[] }
  return body.providers
}

/**
 * An OAuth credential for a distinct account (identity keyed by email).
 *
 * @param {string} email - the account identity.
 * @returns {SeedOAuthCredential} the seeded credential row payload.
 */
function accountCredential(email: string): SeedOAuthCredential {
  return { ...CHAT_CREDENTIAL, email }
}

async function onlyAccountKey(app: AgentApp): Promise<string> {
  const status = await authStatus(app)
  const [account] = status.accounts
  expect(account).toBeDefined()
  return account?.key ?? ''
}

/**
 * Builds the shared fixture helpers for the active-selection tests: each
 * call site owns its harness instance and must `dispose` it in `afterEach`.
 *
 * @returns {SelectionHarness} the selection fixture helpers.
 */
function createSelectionHarness(): SelectionHarness {
  let temp = undefined as TempCredentialStore | undefined
  const stores: AuthCredentialStore[] = []

  async function dispose(): Promise<void> {
    await temp?.cleanup(stores.splice(0))
    temp = undefined
  }

  async function appWithAccounts(
    credentials: SeedOAuthCredential[] = [CHAT_CREDENTIAL],
  ): Promise<{ app: AgentApp; store: AuthCredentialStore }> {
    temp = await createTempCredentialStore()
    const store = createCredentialStore(temp.path)
    stores.push(store)
    for (const credential of credentials) {
      store.upsertAuthCredential('anthropic', credential)
    }
    return { app: createAgentServer({ session: createSession({ credentialStore: store }) }), store }
  }

  /**
   * Simulates a sidecar restart: a brand-new session over the same store file.
   * @returns {AgentApp} the restarted app.
   */
  function reopen(): AgentApp {
    const reopened = createCredentialStore(temp?.path ?? '')
    stores.push(reopened)
    return createAgentServer({ session: createSession({ credentialStore: reopened }) })
  }

  return {
    authStatus,
    pickerCatalog,
    accountCredential,
    onlyAccountKey,
    appWithAccounts,
    reopen,
    dispose,
  }
}

export {
  accountCredential,
  createSelectionHarness,
  pickerCatalog,
  USER_HI,
  type ActiveSelectionBody,
  type AuthStatusBody,
  type SeedOAuthCredential,
  type SelectionHarness,
  type StatusAccount,
}
