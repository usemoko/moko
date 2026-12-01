/**
 * In-process harness for grounded Project turn HTTP tests (#97).
 */

import { createCredentialStore } from '@moko/agent-auth'
import type { AuthCredentialStore } from '@moko/agent-auth'
import type { ProviderAccount } from '@moko/agent-contract'
import { createLearningStore } from '@moko/learning'
import type { LearningStore } from '@moko/learning'
import { Hono } from 'hono'
import { afterEach, expect } from 'vite-plus/test'

import { createAgentServer } from '../src/index'
import type { AgentApp } from '../src/index'
import { createGroundingHandlers } from '../src/routes/grounding'
import { createSession } from '../src/session'
import { CHAT_CREDENTIAL } from './chat/helpers'
import { createTempCredentialStore, postJson } from './helpers'
import type { TempCredentialStore } from './helpers'

const KIMI = 'kimi-coding'
const KIMI_CONSOLE_KEY = 'kimi-console-key-grounding-test-0123456789'

let temp = undefined as TempCredentialStore | undefined
const stores: AuthCredentialStore[] = []
const learningStores: LearningStore[] = []

afterEach(async () => {
  for (const learning of learningStores.splice(0)) {
    learning.close()
  }
  await temp?.cleanup(stores.splice(0))
  temp = undefined
})

interface Harness {
  app: AgentApp
  store: AuthCredentialStore
  learning: LearningStore
  session: ReturnType<typeof createSession>
  groundingApp: Hono
  storePath: string
}

type SeedKind = 'anthropic' | 'kimi' | 'openai'

function seedCredential(store: AuthCredentialStore, seed: SeedKind): void {
  if (seed === 'anthropic') {
    store.upsertAuthCredential('anthropic', { ...CHAT_CREDENTIAL, email: 'claude@example.com' })
    return
  }
  if (seed === 'kimi') {
    store.upsertAuthCredential(KIMI, { type: 'api_key', key: KIMI_CONSOLE_KEY })
    return
  }
  store.upsertAuthCredential('openai', {
    type: 'oauth',
    refresh: 'chatgpt-refresh',
    access: 'chatgpt-access',
    expires: Date.now() + 3_600_000,
    email: 'siwc@example.com',
  })
}

function buildApps(
  store: AuthCredentialStore,
  learning: LearningStore,
): {
  session: ReturnType<typeof createSession>
  app: AgentApp
  groundingApp: Hono
} {
  const session = createSession({ credentialStore: store })
  const app = createAgentServer({ session, learningStore: learning })
  const grounding = createGroundingHandlers(learning)
  const groundingApp = new Hono().post(
    '/projects/:projectId/grounding/confirm',
    ...grounding.confirm,
  )
  return { session, app, groundingApp }
}

async function harness(seed: SeedKind): Promise<Harness> {
  temp = await createTempCredentialStore()
  const store = createCredentialStore(temp.path)
  stores.push(store)
  seedCredential(store, seed)
  const learning = createLearningStore(':memory:')
  learningStores.push(learning)
  const { session, app, groundingApp } = buildApps(store, learning)
  return { app, store, learning, session, groundingApp, storePath: temp.path }
}

async function createProjectChat(
  app: AgentApp,
  overrides: { title?: string; goal?: string } = {},
): Promise<{ projectId: string; chatId: string }> {
  const created = await postJson(app, '/projects', {
    title: overrides.title ?? 'Quorum project',
    goal: overrides.goal ?? 'Learn distributed quorum',
    path: ['Read sources', 'Practice'],
    nextStep: 'Ground a turn',
  })
  expect(created.status).toBe(201)
  const project = (await created.json()) as { id: string }
  const chatRes = await postJson(app, `/projects/${project.id}/chats`, {})
  expect(chatRes.status).toBe(201)
  const chat = (await chatRes.json()) as { id: string }
  return { projectId: project.id, chatId: chat.id }
}

function seedPdfSource(
  learning: LearningStore,
  projectId: string,
  seed: { name: string; passages: { text: string; page?: number }[] },
): { sourceId: string } {
  const detail = learning.sources.createImported(projectId, {
    kind: 'pdf',
    name: seed.name,
    passages: seed.passages,
  })
  expect(detail).toBeDefined()
  const sourceId = detail?.source.id
  expect(sourceId).toEqual(expect.any(String))
  return { sourceId: sourceId! }
}

async function readAccounts(app: AgentApp): Promise<ProviderAccount[]> {
  const statusRes = await app.request('http://127.0.0.1/auth/status')
  expect(statusRes.status).toBe(200)
  const status = (await statusRes.json()) as { accounts: ProviderAccount[] }
  return status.accounts
}

async function firstModelId(app: AgentApp, provider: string): Promise<string> {
  const modelsRes = await app.request('http://127.0.0.1/auth/models')
  expect(modelsRes.status).toBe(200)
  const body = (await modelsRes.json()) as {
    providers: { provider: string; models: { id: string }[] }[]
  }
  const entry = body.providers.find((row) => row.provider === provider)
  const { id } = entry!.models[0]!
  expect(id).toEqual(expect.any(String))
  return id
}

async function pinSelection(app: AgentApp, provider: string): Promise<ProviderAccount> {
  const accounts = await readAccounts(app)
  const account = accounts.find((entry) => entry.provider === provider)
  expect(account).toBeDefined()
  const model = await firstModelId(app, provider)
  const selectRes = await postJson(app, '/auth/selection', {
    provider,
    account: account!.key,
    model,
  })
  expect(selectRes.status).toBe(204)
  return account!
}

function findAccount(
  accounts: ProviderAccount[],
  match: { provider: string; type?: string },
): ProviderAccount | undefined {
  return accounts.find((entry) => {
    if (entry.provider !== match.provider) {
      return false
    }
    return match.type === undefined || entry.type === match.type
  })
}

async function listSessionAccounts(session: Harness['session']): Promise<ProviderAccount[]> {
  return (await session.listAccounts()) as ProviderAccount[]
}

function requireSiwcAccount(accounts: ProviderAccount[]): ProviderAccount {
  const siwc = findAccount(accounts, { provider: 'openai', type: 'oauth' })
  expect(siwc).toBeDefined()
  return siwc!
}

function assertSiwcGroundingBlocked(
  accounts: ProviderAccount[],
  store: AuthCredentialStore,
  key: string,
): void {
  expect(findAccount(accounts, { provider: 'openai', type: 'oauth' })).toMatchObject({
    provider: 'openai',
    type: 'oauth',
    key,
    groundingEligible: false,
  })
  expect(store.isGroundingIneligible('openai', key)).toBe(true)
}

async function listAccountsAfterReopen(storePath: string): Promise<ProviderAccount[]> {
  const reopened = createCredentialStore(storePath)
  try {
    const session = createSession({ credentialStore: reopened })
    return await listSessionAccounts(session)
  } finally {
    reopened.close()
  }
}

async function postConfirm(
  groundingApp: Hono,
  projectId: string,
  account: string,
): Promise<number> {
  const response = await groundingApp.request(
    `http://127.0.0.1/projects/${projectId}/grounding/confirm`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ provider: KIMI, account }),
    },
  )
  return response.status
}

export {
  assertSiwcGroundingBlocked,
  createProjectChat,
  findAccount,
  harness,
  listAccountsAfterReopen,
  listSessionAccounts,
  pinSelection,
  postConfirm,
  requireSiwcAccount,
  seedPdfSource,
  KIMI,
  KIMI_CONSOLE_KEY,
}
export type { Harness }
