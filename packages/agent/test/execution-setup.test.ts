import { createLearningStore } from '@moko/learning'
import { describe, expect, it } from 'vite-plus/test'

import { createAgentServer, createAgentServices, createApp } from '../src/index'
import type { Toolchain } from '../src/index'

const PYTHON: Toolchain = {
  language: 'python',
  command: 'python3',
  args: ['-I'],
  fileName: 'main.py',
}

function setupApp(detected: Toolchain[] = [PYTHON]) {
  const learning = createLearningStore(':memory:')
  const services = createAgentServices({
    learningStore: learning,
    detectToolchains: async () => detected,
  })
  return { app: createApp(services), services, learning }
}

async function json(response: Response | Promise<Response>) {
  const res = await response
  expect(res.status).toBe(200)
  return res.json() as Promise<Record<string, unknown>>
}

describe('Execution setup (#159)', () => {
  it('starts incomplete with no consent and no toolchains', async () => {
    const { app, services } = setupApp()
    expect(await json(app.request('/execution-setup'))).toEqual({
      runnerLocation: 'local',
      consented: false,
      consentedAt: null,
      toolchains: [],
      detectedAt: null,
      complete: false,
    })
    expect(services.execution.isComplete()).toBe(false)
    expect(services.execution.runnerSetup()).toEqual({ consented: false, toolchains: [] })
  })

  it('completes only once toolchains are detected and the learner consents', async () => {
    const { app, services } = setupApp()
    const detected = await json(app.request('/execution-setup/detect', { method: 'POST' }))
    expect(detected).toMatchObject({ toolchains: [PYTHON], complete: false })

    const consented = await json(
      app.request('/execution-setup/consent', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ consented: true }),
      }),
    )
    expect(consented).toMatchObject({ consented: true, complete: true })
    expect(typeof consented.consentedAt).toBe('number')
    expect(services.execution.runnerSetup()).toEqual({ consented: true, toolchains: [PYTHON] })
  })

  it('stays incomplete when no toolchain is found, and consent can be withdrawn', async () => {
    const { app, services } = setupApp([])
    await json(app.request('/execution-setup/detect', { method: 'POST' }))
    services.execution.setConsent(true)
    expect(services.execution.isComplete()).toBe(false)
    services.execution.setConsent(false)
    expect(services.execution.read()).toMatchObject({ consented: false, consentedAt: null })
  })

  it('persists setup in the learning store', async () => {
    const { services, learning } = setupApp()
    await services.execution.detect()
    services.execution.setConsent(true)
    const app = createAgentServer({ learningStore: learning })
    expect(await json(app.request('/execution-setup'))).toMatchObject({ complete: true })
  })

  it('rejects malformed consent bodies', async () => {
    const { app } = setupApp()
    const res = await app.request('/execution-setup/consent', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ consented: 'yes' }),
    })
    expect(res.status).toBe(400)
  })
})
