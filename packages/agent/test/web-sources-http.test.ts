import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import {
  WEB_SOURCE_FETCH_FAILED,
  WEB_SOURCE_NON_TEXT,
  WEB_SOURCE_SIGN_IN_REQUIRED,
} from '../src/routes/web-source'
import {
  appWithAccount,
  cleanupWebSourcesFixture,
  createProject,
  createWebSourcesFixture,
  expectCreatedUrlSource,
  expectCreateUrlRejected,
  expectRefreshReplacesText,
  htmlPage,
  stubMutablePageFetch,
  stubPageFetch,
} from './web-sources-helpers'

/**
 * Sidecar HTTP for public web page sources (#96): create/refresh with stubbed
 * global fetch. No automatic refresh — only explicit POST …/refresh.
 */

const fixture = createWebSourcesFixture()

afterEach(async () => {
  vi.unstubAllGlobals()
  await cleanupWebSourcesFixture(fixture)
})

describe('Web sources HTTP create (#96)', () => {
  it('stores a successful URL fetch with text and fetch time', async () => {
    stubPageFetch(htmlPage('Incident write-up', '<main><p>Stale reads under partition.</p></main>'))
    const app = await appWithAccount(fixture)
    const project = await createProject(app)
    const source = await expectCreatedUrlSource({
      app,
      projectId: project.id,
      url: 'https://example.com/incident',
      name: 'Incident write-up',
      textSnippet: 'Stale reads under partition.',
    })
    const detail = await app.request(`http://127.0.0.1/projects/${project.id}/sources/${source.id}`)
    expect(detail.status).toBe(200)
    const detailBody = (await detail.json()) as {
      source: { fetchedAt?: number; originUrl?: string }
    }
    expect(detailBody.source.fetchedAt).toBe(source.fetchedAt)
    expect(detailBody.source.originUrl).toBe('https://example.com/incident')
  })
})

describe('Web sources HTTP refresh (#96)', () => {
  it('refreshes on demand only, replacing text and fetchedAt', async () => {
    const { generation } = stubMutablePageFetch()
    const app = await appWithAccount(fixture)
    const project = await createProject(app)
    await expectRefreshReplacesText({ app, projectId: project.id, gen: generation })
  })
})

describe('Web sources HTTP fetch failure (#96)', () => {
  it('rejects fetch failure without storing a source', async () => {
    const app = await appWithAccount(fixture)
    const project = await createProject(app)
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        throw new TypeError('network down')
      }),
    )
    await expectCreateUrlRejected({
      app,
      projectId: project.id,
      url: 'https://example.com/down',
      error: WEB_SOURCE_FETCH_FAILED,
      emptyList: true,
    })
  })
})

describe('Web sources HTTP sign-in wall (#96)', () => {
  it('rejects sign-in wall without storing a source', async () => {
    const app = await appWithAccount(fixture)
    const project = await createProject(app)
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Response(
            htmlPage(
              'Log in to continue',
              '<form><input type="password" name="password" /><p>Sign in with your account. Forgot password?</p></form>',
            ),
            { status: 200, headers: { 'content-type': 'text/html' } },
          ),
      ),
    )
    await expectCreateUrlRejected({
      app,
      projectId: project.id,
      url: 'https://example.com/walled',
      error: WEB_SOURCE_SIGN_IN_REQUIRED,
    })
  })
})

describe('Web sources HTTP non-text (#96)', () => {
  it('rejects non-text without storing a source', async () => {
    const app = await appWithAccount(fixture)
    const project = await createProject(app)
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Response(new Uint8Array([1, 2, 3]), {
            status: 200,
            headers: { 'content-type': 'image/png' },
          }),
      ),
    )
    await expectCreateUrlRejected({
      app,
      projectId: project.id,
      url: 'https://example.com/photo.png',
      error: WEB_SOURCE_NON_TEXT,
      emptyList: true,
    })
  })
})
