import { describe, expect, it } from 'vite-plus/test'

import { createAgentApp } from '../src/index'

describe('GET /health', () => {
  it('answers ok', async () => {
    const app = createAgentApp()

    const response = await app.request('http://127.0.0.1/health')

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/json')
    expect(await response.json()).toEqual({ ok: true })
  })
})
