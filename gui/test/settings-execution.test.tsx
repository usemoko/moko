import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { renderApp } from './render-app'

const PYTHON = { language: 'python', command: 'python3', args: ['-I'], fileName: 'main.py' }

interface Setup {
  runnerLocation: 'local'
  consented: boolean
  consentedAt: number | null
  toolchains: (typeof PYTHON)[]
  detectedAt: number | null
  complete: boolean
}

let current: Setup
let detected: (typeof PYTHON)[]

function withComplete(next: Omit<Setup, 'complete'>): Setup {
  return { ...next, complete: next.consented && next.toolchains.length > 0 }
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
}

function stubFetch(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const path = new URL(raw, 'http://127.0.0.1:8788').pathname
      const method = (init?.method ?? 'GET').toUpperCase()
      if (path === '/execution-setup/detect' && method === 'POST') {
        current = withComplete({ ...current, toolchains: detected, detectedAt: 2 })
      }
      if (path === '/execution-setup/consent' && method === 'PUT') {
        const { consented } = JSON.parse(String(init?.body)) as { consented: boolean }
        current = withComplete({ ...current, consented, consentedAt: consented ? 3 : null })
      }
      if (path.startsWith('/execution-setup')) return json(current)
      const bodies: Record<string, unknown> = {
        '/auth/status': { accounts: [], reLogin: [], selection: null },
        '/chats': { chats: [] },
        '/projects': { projects: [] },
      }
      return json(bodies[path] ?? { providers: [] })
    }),
  )
}

beforeEach(() => {
  current = withComplete({
    runnerLocation: 'local',
    consented: false,
    consentedAt: null,
    toolchains: [],
    detectedAt: null,
  })
  detected = [PYTHON]
  stubFetch()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function openTab() {
  renderApp('/settings?tab=execution')
  return screen.findByRole('switch', { name: 'Allow running code on this computer' })
}

describe('Settings › Code execution (#159)', () => {
  it('completes setup after detecting a toolchain and allowing local runs', async () => {
    const consent = await openTab()
    expect(screen.getByText(/Running code stays off/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Check for toolchains' }))
    const list = await screen.findByRole('list', { name: 'Detected toolchains' })
    expect(within(list).getByText('Python (python3)')).toBeTruthy()

    fireEvent.click(consent)
    await screen.findByText(/Setup complete/)
  })

  it('explains when no toolchain is found and stays incomplete', async () => {
    detected = []
    await openTab()
    fireEvent.click(screen.getByRole('button', { name: 'Check for toolchains' }))
    await screen.findByText(/No supported toolchain found/)
    fireEvent.click(screen.getByRole('switch', { name: 'Allow running code on this computer' }))
    await waitFor(() => expect(current.consented).toBe(true))
    expect(screen.queryByText(/Setup complete/)).toBeNull()
  })
})
