import { describe, expect, it } from 'vite-plus/test'

import { createAgentServer, GUI_WEBVIEW_ORIGINS } from '../src/index'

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
