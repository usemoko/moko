import { createCredentialStore } from '@moko/agent-auth'
import { createLearningStore } from '@moko/learning'
import { describe, expect, it } from 'vite-plus/test'

import { createAgentServer } from '../src/index'

describe('GET /health', () => {
  it('answers ok', async ({ onTestFinished }) => {
    const credentialStore = createCredentialStore(':memory:')
    const learningStore = createLearningStore(':memory:')
    onTestFinished(() => {
      credentialStore.close()
      learningStore.close()
    })
    const app = createAgentServer({ credentialStore, learningStore })

    const response = await app.request('http://127.0.0.1/health')

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/json')
    expect(await response.json()).toEqual({ ok: true })
  })
})
