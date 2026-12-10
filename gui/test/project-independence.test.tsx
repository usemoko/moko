import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { ProjectIndependence } from '../src/components/focus/project-independence'
import { jsonResponse } from './focus-recap-helpers'

const PROJECT_ID = '770e8400-e29b-41d4-a716-446655440071'

function counts(independent: number, assisted: number, revealed: number) {
  return { independent, assisted, revealed }
}

function installFetch(response: Response) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : input, 'http://127.0.0.1:8788')
      if (url.pathname === `/projects/${PROJECT_ID}/independence`) return response
      return jsonResponse({ error: 'unhandled' }, 500)
    }),
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Project independence', () => {
  it('lists Independent, Assisted and revealed counts overall and per Concept tag', async () => {
    installFetch(
      jsonResponse({
        independence: {
          total: counts(2, 1, 1),
          byTag: [
            { tag: 'quorum', counts: counts(2, 0, 0) },
            { tag: 'unused', counts: counts(0, 0, 0) },
          ],
          untagged: counts(0, 1, 1),
        },
      }),
    )
    render(<ProjectIndependence projectId={PROJECT_ID} />)
    const section = await screen.findByRole('region', { name: 'Independence' })
    expect(within(section).getByText('All work')).toBeTruthy()
    expect(within(section).getByText('2 Independent · 1 Assisted · 1 Revealed')).toBeTruthy()
    expect(within(section).getByText('quorum')).toBeTruthy()
    expect(within(section).getByText('Untagged')).toBeTruthy()
    expect(within(section).queryByText('unused')).toBeNull()
  })

  it('renders nothing before any problem is attempted or revealed', async () => {
    const response = jsonResponse({
      independence: { total: counts(0, 0, 0), byTag: [], untagged: counts(0, 0, 0) },
    })
    installFetch(response)
    const { container } = render(<ProjectIndependence projectId={PROJECT_ID} />)
    await vi.waitFor(() => expect(response.bodyUsed).toBe(true))
    expect(container.innerHTML).toBe('')
  })

  it('shows the sidecar error', async () => {
    installFetch(jsonResponse({ error: 'unknown project' }, 404))
    render(<ProjectIndependence projectId={PROJECT_ID} />)
    expect((await screen.findByRole('alert')).textContent).toContain('unknown project')
  })
})
