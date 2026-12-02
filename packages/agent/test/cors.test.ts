import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'

import { createAgentServer, GUI_WEBVIEW_ORIGINS } from '../src/index'
import { createTempCredentialStore } from './helpers'
import type { TempCredentialStore } from './helpers'

/**
 * CORS composition checks. Pin credential + learning store paths so bare
 * createAgentServer never opens the real user databases.
 */

let temp = undefined as TempCredentialStore | undefined

beforeEach(async () => {
  temp = await createTempCredentialStore({ suffix: 'moko-cors-' })
})

afterEach(async () => {
  await temp?.cleanup()
  temp = undefined
})

describe('CORS', () => {
  it.each(GUI_WEBVIEW_ORIGINS)('allows preflight from the gui origin %s', async (origin) => {
    const app = createAgentServer()

    const response = await app.request('http://127.0.0.1/chat', {
      method: 'OPTIONS',
      headers: {
        origin,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type',
      },
    })

    expect(response.status).toBe(204)
    expect(response.headers.get('access-control-allow-origin')).toBe(origin)
    expect(response.headers.get('access-control-allow-headers')).toContain('Content-Type')
  })

  it('echoes an allowed origin on a simple request', async () => {
    const app = createAgentServer()

    const response = await app.request('http://127.0.0.1/health', {
      headers: { origin: 'tauri://localhost' },
    })

    expect(response.status).toBe(200)
    expect(response.headers.get('access-control-allow-origin')).toBe('tauri://localhost')
  })

  it('withholds the allow-origin header from other origins', async () => {
    const app = createAgentServer()

    const response = await app.request('http://127.0.0.1/health', {
      headers: { origin: 'http://evil.test' },
    })

    expect(response.headers.get('access-control-allow-origin')).toBeNull()
  })
})

const TRANSPORT_TOKEN = 'test-transport-token'

describe('transport auth', () => {
  it('rejects a request without the token and leaves no side effects', async () => {
    const app = createAgentServer({}, TRANSPORT_TOKEN)

    const created = await app.request('http://127.0.0.1/projects', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'Stale reads',
        goal: 'Diagnose stale reads',
        path: ['Lag', 'Quorum'],
        nextStep: 'Try a scenario',
      }),
    })
    expect(created.status).toBe(401)

    const listed = await app.request('http://127.0.0.1/projects', {
      headers: { authorization: `Bearer ${TRANSPORT_TOKEN}` },
    })
    expect(listed.status).toBe(200)
    expect(await listed.json()).toEqual({ projects: [] })
  })

  it('rejects a wrong token', async () => {
    const app = createAgentServer({}, TRANSPORT_TOKEN)

    const response = await app.request('http://127.0.0.1/health', {
      headers: { authorization: 'Bearer not-the-token' },
    })

    expect(response.status).toBe(401)
  })

  it('accepts the launch token', async () => {
    const app = createAgentServer({}, TRANSPORT_TOKEN)

    const response = await app.request('http://127.0.0.1/health', {
      headers: { authorization: `Bearer ${TRANSPORT_TOKEN}` },
    })

    expect(response.status).toBe(200)
  })

  it('answers preflight without the token and allows the authorization header', async () => {
    const app = createAgentServer({}, TRANSPORT_TOKEN)

    const response = await app.request('http://127.0.0.1/chat', {
      method: 'OPTIONS',
      headers: {
        origin: 'tauri://localhost',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type,authorization',
      },
    })

    expect(response.status).toBe(204)
    expect(response.headers.get('access-control-allow-origin')).toBe('tauri://localhost')
    expect(response.headers.get('access-control-allow-headers')).toContain('Authorization')
  })
})
