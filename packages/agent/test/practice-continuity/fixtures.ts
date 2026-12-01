import { createCredentialStore } from '@moko/agent-auth'
import type { AuthCredentialStore, OAuthCredential } from '@moko/agent-auth'
import { createLearningStore } from '@moko/learning'
import type { LearningStore } from '@moko/learning'
import { afterEach, expect, vi } from 'vite-plus/test'

import { createAgentServer } from '../../src/index'
import type { AgentApp } from '../../src/index'
import { createSession } from '../../src/session'
import { createTempCredentialStore, postJson } from '../helpers'
import type { TempCredentialStore } from '../helpers'
import { KIMI, kimiAccount } from '../kimi/harness'

const MODEL_A = 'claude-fable-5'
const MODEL_B = 'claude-haiku-4-5'
const KIMI_MODEL = 'k3'
const ADA_ACCESS = 'sk-ant-oat01-ada-continuity'
const GRACE_ACCESS = 'sk-ant-oat01-grace-continuity'
const KIMI_ACCESS = 'kimi-continuity-access'
const STATEMENT = 'What is 2+2?'
const SOLUTION = 'prepared-solution-must-stay-hidden'
const DRAFT = 'draft-continuity-partial-work'
const HINT = 'accepted-help-use-place-value'
const FAILED_TEXT = 'continuity-fail-turn-must-not-commit'

interface CredentialRow {
  provider: string
  credential: OAuthCredential
}

interface StatusAccount {
  provider: string
  key: string
  email?: string
}

interface SelectionBody {
  provider: string
  account: string
  model: string
}

interface AuthStatusBody {
  accounts: StatusAccount[]
  selection: SelectionBody | null
}

let temp = undefined as TempCredentialStore | undefined
const stores: AuthCredentialStore[] = []
const learningStores: LearningStore[] = []

function installContinuityCleanup(): void {
  afterEach(async () => {
    await resetContinuity()
  })
}

async function resetContinuity(): Promise<void> {
  vi.unstubAllGlobals()
  closeLearningStores()
  await temp?.cleanup(stores.splice(0))
  temp = undefined
}

function closeLearningStores(): void {
  for (const learning of learningStores.splice(0)) {
    learning.close()
  }
}

function anthropicAccount(email: string, access: string): OAuthCredential {
  return {
    type: 'oauth',
    refresh: `${email}-refresh`,
    access,
    expires: Date.now() + 3_600_000,
    email,
  }
}

function bearer(access: string): string {
  return `Bearer ${access}`
}

function adaRow(): CredentialRow {
  return { provider: 'anthropic', credential: anthropicAccount('ada@example.com', ADA_ACCESS) }
}

function graceRow(): CredentialRow {
  return {
    provider: 'anthropic',
    credential: anthropicAccount('grace@example.com', GRACE_ACCESS),
  }
}

function kimiRow(): CredentialRow {
  return { provider: KIMI, credential: { ...kimiAccount(KIMI_ACCESS) } }
}

function adaExpected(): { authorization: string; model: string } {
  return { authorization: bearer(ADA_ACCESS), model: MODEL_A }
}

function graceExpected(): { authorization: string; model: string } {
  return { authorization: bearer(GRACE_ACCESS), model: MODEL_A }
}

function seedCredentialStore(path: string, rows: CredentialRow[]): AuthCredentialStore {
  const store = createCredentialStore(path)
  stores.push(store)
  for (const row of rows) {
    store.upsertAuthCredential(row.provider, row.credential)
  }
  return store
}

async function appWith(rows: CredentialRow[]): Promise<AgentApp> {
  temp = await createTempCredentialStore({ suffix: 'moko-practice-continuity-' })
  const store = seedCredentialStore(temp.path, rows)
  const learning = createLearningStore(':memory:')
  learningStores.push(learning)
  return createAgentServer({
    session: createSession({ credentialStore: store }),
    learningStore: learning,
  })
}

function singleAdaApp(): Promise<AgentApp> {
  return appWith([adaRow()])
}

function twoAnthropicApp(): Promise<AgentApp> {
  return appWith([adaRow(), graceRow()])
}

function crossProviderApp(): Promise<AgentApp> {
  return appWith([adaRow(), kimiRow()])
}

async function authStatus(app: AgentApp): Promise<AuthStatusBody> {
  const response = await app.request('http://127.0.0.1/auth/status')
  expect(response.status).toBe(200)
  return (await response.json()) as AuthStatusBody
}

async function accountKey(app: AgentApp, provider: string, email?: string): Promise<string> {
  const status = await authStatus(app)
  const match = status.accounts.find((account) => matchesAccount(account, provider, email))
  expect(match).toBeDefined()
  return match?.key ?? ''
}

function matchesAccount(account: StatusAccount, provider: string, email?: string): boolean {
  return account.provider === provider && (email === undefined || account.email === email)
}

async function select(app: AgentApp, selection: SelectionBody): Promise<void> {
  const response = await postJson(app, '/auth/selection', selection)
  expect(response.status).toBe(204)
}

async function expectSelection(app: AgentApp, selection: SelectionBody): Promise<void> {
  const status = await authStatus(app)
  expect(status.selection).toEqual(selection)
}

async function selectAda(app: AgentApp, model: string): Promise<string> {
  const account = await accountKey(app, 'anthropic', 'ada@example.com')
  await select(app, { provider: 'anthropic', account, model })
  return account
}

async function selectAdaSelection(app: AgentApp, model: string): Promise<SelectionBody> {
  const account = await selectAda(app, model)
  return { provider: 'anthropic', account, model }
}

export {
  ADA_ACCESS,
  accountKey,
  adaExpected,
  bearer,
  crossProviderApp,
  DRAFT,
  expectSelection,
  FAILED_TEXT,
  graceExpected,
  HINT,
  installContinuityCleanup,
  KIMI_ACCESS,
  KIMI_MODEL,
  MODEL_A,
  MODEL_B,
  select,
  selectAda,
  selectAdaSelection,
  singleAdaApp,
  SOLUTION,
  STATEMENT,
  twoAnthropicApp,
}
export type { SelectionBody }
