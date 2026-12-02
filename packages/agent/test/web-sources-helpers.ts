import { createCredentialStore } from '@moko/agent-auth'
import type { AuthCredentialStore } from '@moko/agent-auth'
import { createLearningStore } from '@moko/learning'
import type { LearningStore } from '@moko/learning'
import { expect, vi } from 'vite-plus/test'

import { createAgentServer } from '../src/index'
import type { AgentApp } from '../src/index'
import { setWebSourceNetworkForTests } from '../src/routes/web-source'
import { createSession } from '../src/session'
import { CHAT_CREDENTIAL } from './chat/helpers'
import { createTempCredentialStore, postJson } from './helpers'
import type { TempCredentialStore } from './helpers'

interface WebSourcesFixture {
  stores: AuthCredentialStore[]
  learningStores: LearningStore[]
  temp: TempCredentialStore | undefined
}

interface UrlSourceBody {
  source: {
    id: string
    name: string
    kind: string
    originUrl?: string
    fetchedAt?: number
    passages: { text: string }[]
  }
}

function createWebSourcesFixture(): WebSourcesFixture {
  return { stores: [], learningStores: [], temp: undefined }
}

async function cleanupWebSourcesFixture(fixture: WebSourcesFixture): Promise<void> {
  setWebSourceNetworkForTests(undefined)
  for (const learning of fixture.learningStores.splice(0)) {
    learning.close()
  }
  await fixture.temp?.cleanup(fixture.stores.splice(0))
  fixture.temp = undefined
}

async function appWithAccount(fixture: WebSourcesFixture): Promise<AgentApp> {
  stubWebSourceFetch()
  fixture.temp = await createTempCredentialStore()
  const store = createCredentialStore(fixture.temp.path)
  fixture.stores.push(store)
  store.upsertAuthCredential('anthropic', CHAT_CREDENTIAL)
  const learning = createLearningStore(':memory:')
  fixture.learningStores.push(learning)
  return createAgentServer({
    session: createSession({ credentialStore: store }),
    learningStore: learning,
  })
}

async function createProject(app: AgentApp): Promise<{ id: string }> {
  const created = await postJson(app, '/projects', {
    title: 'Web sources fixture',
    goal: 'Fetch public pages',
    path: ['Read'],
    nextStep: 'Add a URL',
  })
  expect(created.status).toBe(201)
  return (await created.json()) as { id: string }
}

function htmlPage(title: string, body: string): string {
  return `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`
}

function stubWebSourceFetch(): void {
  setWebSourceNetworkForTests({
    resolve: async () => [{ address: '93.184.216.34', family: 4 }],
    transport: async (target, { signal }) =>
      fetch(target.href, { credentials: 'omit', redirect: 'manual', signal }),
  })
}

function stubPageFetch(page: string): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('example.com')) {
        expect(init?.credentials ?? 'omit').toBe('omit')
        return new Response(page, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        })
      }
      return new Response('unexpected', { status: 500 })
    }),
  )
}

async function createUrlSource(
  app: AgentApp,
  projectId: string,
  url: string,
): Promise<{ status: number; body: UrlSourceBody }> {
  const created = await postJson(app, `/projects/${projectId}/sources`, { kind: 'url', url })
  return { status: created.status, body: (await created.json()) as UrlSourceBody }
}

async function listSources(app: AgentApp, projectId: string): Promise<unknown[]> {
  const listed = await app.request(`http://127.0.0.1/projects/${projectId}/sources`)
  const listBody = (await listed.json()) as { sources: unknown[] }
  return listBody.sources
}

async function expectCreatedUrlSource(input: {
  app: AgentApp
  projectId: string
  url: string
  name: string
  textSnippet: string
}): Promise<UrlSourceBody['source']> {
  const { app, projectId, url, name, textSnippet } = input
  const created = await createUrlSource(app, projectId, url)
  expect(created.status).toBe(201)
  const { source } = created.body
  expect(source.kind).toBe('url')
  expect(source.name).toBe(name)
  expect(source.originUrl).toBe(url)
  expect(typeof source.fetchedAt).toBe('number')
  expect(source.passages.map((p) => p.text).join('')).toContain(textSnippet)
  return source
}

async function expectCreateUrlRejected(input: {
  app: AgentApp
  projectId: string
  url: string
  error: string
  emptyList?: boolean
}): Promise<void> {
  const { app, projectId, url, error, emptyList } = input
  const failed = await createUrlSource(app, projectId, url)
  expect(failed.status).toBeGreaterThanOrEqual(400)
  expect((failed.body as { error: string }).error).toBe(error)
  if (emptyList) {
    expect(await listSources(app, projectId)).toEqual([])
  }
}

function stubMutablePageFetch(): { generation: () => number } {
  let generation = 0
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => {
      if (!String(input).includes('example.com')) {
        return new Response('unexpected', { status: 500 })
      }
      generation += 1
      const label = generation === 1 ? 'first copy' : 'second copy'
      return new Response(htmlPage('Mutable page', `<p>${label}</p>`), {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    }),
  )
  return { generation: () => generation }
}

function assertRefreshBodies(
  first: UrlSourceBody['source'],
  second: UrlSourceBody['source'],
  gen: () => number,
): void {
  expect(first.passages.map((p) => p.text).join('')).toContain('first copy')
  expect(second.id).toBe(first.id)
  expect(second.passages.map((p) => p.text).join('')).toContain('second copy')
  expect(second.fetchedAt).toBeGreaterThanOrEqual(first.fetchedAt as number)
  expect(gen()).toBe(2)
}

async function expectRefreshReplacesText(input: {
  app: AgentApp
  projectId: string
  gen: () => number
}): Promise<void> {
  const { app, projectId, gen } = input
  const created = await createUrlSource(app, projectId, 'https://example.com/mutable')
  expect(created.status).toBe(201)
  expect(gen()).toBe(1)
  const first = created.body.source
  const refreshed = await postJson(app, `/projects/${projectId}/sources/${first.id}/refresh`, {})
  expect(refreshed.status).toBe(200)
  const second = ((await refreshed.json()) as UrlSourceBody).source
  assertRefreshBodies(first, second, gen)
}

export {
  appWithAccount,
  cleanupWebSourcesFixture,
  createProject,
  createUrlSource,
  createWebSourcesFixture,
  expectCreatedUrlSource,
  expectCreateUrlRejected,
  expectRefreshReplacesText,
  htmlPage,
  listSources,
  stubMutablePageFetch,
  stubWebSourceFetch,
  stubPageFetch,
  type UrlSourceBody,
  type WebSourcesFixture,
}
