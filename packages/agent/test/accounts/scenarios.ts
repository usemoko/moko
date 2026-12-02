import { expect } from 'vite-plus/test'

import { createAgentServer } from '../../src/index'
import type { AgentApp } from '../../src/index'
import { postChat, startChatStream } from '../chat/helpers'
import { expectAccounts, postJson } from '../helpers'
import { expectDelta, expectDoneText } from '../sse'
import {
  CHAT_MODEL,
  anthropicAccount,
  freshTempStore,
  loginAnthropic,
  loginApiKey,
  mockAccountApi,
  stubFetchToFail,
} from './harness'
import type { ApiCalls, LoginIdentity } from './harness'

interface MockedApp {
  app: AgentApp
  calls: ApiCalls
  identity: LoginIdentity
}

async function isolatedAppSetup(): Promise<AgentApp> {
  await freshTempStore()
  stubFetchToFail()
  return createAgentServer()
}

async function setupMockedApp(email: string): Promise<MockedApp> {
  await freshTempStore()
  const identity = { email, rotated: false }
  const calls = mockAccountApi(identity)
  const app = createAgentServer()
  return { app, calls, identity }
}

function loginAs(
  app: AgentApp,
  identity: LoginIdentity,
  email: string,
): Promise<Record<string, unknown>> {
  identity.email = email
  return loginAnthropic(app, anthropicAccount(email))
}

async function loginAsSelected(
  app: AgentApp,
  identity: LoginIdentity,
  email: string,
): Promise<Record<string, unknown>> {
  const account = await loginAs(app, identity, email)
  await selectAccount(app, account)
  return account
}

async function rotateAndRelogin(
  app: AgentApp,
  identity: LoginIdentity,
  target: { email: string; expected: Record<string, unknown> },
): Promise<Record<string, unknown>> {
  identity.email = target.email
  identity.rotated = true
  const again = await loginAnthropic(app, anthropicAccount(target.email))
  expect(again).toEqual(target.expected)
  return again
}

async function selectAccount(app: AgentApp, account: Record<string, unknown>): Promise<void> {
  const select = await postJson(app, '/auth/selection', {
    provider: 'anthropic',
    account: account.key,
    model: CHAT_MODEL,
  })
  expect(select.status).toBe(204)
}

async function deleteAccount(
  app: AgentApp,
  target: { provider: string; account: string; status: number },
): Promise<void> {
  const removed = await postJson(app, '/auth/accounts/delete', target)
  expect(removed.status).toBe(target.status)
}

async function deleteAndExpectAccounts(
  app: AgentApp,
  target: { provider: string; account: string; status: number },
  listing: { remaining: Record<string, unknown>[]; selection?: Record<string, unknown> },
): Promise<void> {
  await deleteAccount(app, target)
  await expectAccounts(app, listing.remaining, listing.selection)
}

async function expectChatOnAccount(
  app: AgentApp,
  calls: ApiCalls,
  check: { account: Record<string, unknown>; authorization: string },
): Promise<void> {
  const chat = await startChatStream(app, 'Hi')
  expect(chat.response.status).toBe(200)
  await expectDelta(chat.events, 'hello from moko')
  const payload = await expectDoneText(chat.events, 'hello from moko')
  expect(payload).toMatchObject({
    provider: check.account.provider,
    account: check.account.key,
    model: CHAT_MODEL,
  })
  expect(calls.authorizations).toEqual([check.authorization])
  expect(calls.chatBodies[0]).toMatchObject({ model: CHAT_MODEL })
}

async function expectChatSignedOut(app: AgentApp): Promise<void> {
  const chat = await postChat(app, 'Hi')
  expect(chat.status).toBe(401)
}

async function expectStatus(
  app: AgentApp,
  accounts: Record<string, unknown>[],
  selection: Record<string, unknown>,
): Promise<void> {
  const status = await app.request('http://127.0.0.1/auth/status')
  const body = (await status.json()) as {
    accounts: Record<string, unknown>[]
    selection: { provider: string; account: string; model: string } | null
  }
  expect(body.accounts).toEqual(accounts)
  expect(body.selection).toMatchObject(selection)
}

async function expectSelectedRemovalReselectsSameProvider(
  app: AgentApp,
  ada: Record<string, unknown>,
  grace: Record<string, unknown>,
): Promise<void> {
  await deleteAndExpectAccounts(
    app,
    { provider: 'anthropic', account: String(grace.key), status: 204 },
    {
      remaining: [ada],
      selection: { provider: 'anthropic', account: ada.key, model: CHAT_MODEL },
    },
  )
}

async function expectProviderRemovalFallsBack(
  app: AgentApp,
  ada: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const openai = await loginApiKey(app, 'openai', 'sk-test-openai-key')
  await deleteAccount(app, { provider: 'anthropic', account: String(ada.key), status: 204 })
  await expectStatus(app, [openai], { provider: 'openai', account: String(openai.key) })
  return openai
}

async function expectFinalRemovalSignsOut(
  app: AgentApp,
  openai: Record<string, unknown>,
): Promise<void> {
  await deleteAccount(app, { provider: 'openai', account: String(openai.key), status: 204 })
  await expectAccounts(app, [])
  await expectChatSignedOut(app)
}

async function expectCatalogHasModel(
  app: AgentApp,
  provider: string,
  model: string,
): Promise<void> {
  const models = await app.request('http://127.0.0.1/auth/models')
  const catalog = (await models.json()) as {
    providers: { provider: string; models: { id: string }[] }[]
  }
  const entries = catalog.providers.find((entry) => entry.provider === provider)?.models
  expect(entries?.length).toBeGreaterThan(0)
  expect(entries?.map((entry) => entry.id)).toContain(model)
}

async function expectSecretAbsent(app: AgentApp, secret: string): Promise<void> {
  const status = await app.request('http://127.0.0.1/auth/status')
  expect(JSON.stringify(await status.json())).not.toContain(secret)
}

async function expectProviderAuthTypes(
  app: AgentApp,
  expected: Record<string, string[]>,
): Promise<void> {
  const response = await app.request('http://127.0.0.1/auth/providers')
  const body = (await response.json()) as { providers: { id: string; authTypes: string[] }[] }
  const byId = new Map(body.providers.map((provider) => [provider.id, provider.authTypes]))
  for (const [id, authTypes] of Object.entries(expected)) {
    expect(byId.get(id)).toEqual(authTypes)
  }
}

async function expectLoginRejected(app: AgentApp, body: unknown, status: number): Promise<void> {
  const response = await app.request('http://127.0.0.1/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  expect(response.status).toBe(status)
}

export {
  deleteAccount,
  deleteAndExpectAccounts,
  expectCatalogHasModel,
  expectChatOnAccount,
  expectChatSignedOut,
  expectFinalRemovalSignsOut,
  expectLoginRejected,
  expectProviderAuthTypes,
  expectProviderRemovalFallsBack,
  expectSecretAbsent,
  expectSelectedRemovalReselectsSameProvider,
  expectStatus,
  isolatedAppSetup,
  loginAs,
  loginAsSelected,
  rotateAndRelogin,
  selectAccount,
  setupMockedApp,
}
