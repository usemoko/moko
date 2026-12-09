import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { ProjectFolder } from '../src/components/sources/project-folder'

const PROJECT_ID = '660e8400-e29b-41d4-a716-446655440011'
const ROOT = '/home/learner/code/todo'

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function stubRepo(initial: string | null, reject?: string) {
  let rootPath = initial
  const calls: { method: string; body?: unknown }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = (
        init?.method ?? (input instanceof Request ? input.method : 'GET')
      ).toUpperCase()
      const path = new URL(raw, 'http://127.0.0.1:8788').pathname
      if (path !== `/projects/${PROJECT_ID}/repo`) return json({ error: 'unhandled' }, 500)
      const text = init?.body ?? (input instanceof Request ? await input.text() : '')
      const body = text ? (JSON.parse(String(text)) as { rootPath: string }) : undefined
      calls.push({ method, ...(body ? { body } : {}) })
      if (method === 'PUT') {
        if (reject) return json({ error: reject }, 400)
        rootPath = body!.rootPath
      }
      if (method === 'DELETE') rootPath = null
      return json({ repo: rootPath === null ? null : { rootPath, attachedAt: 1 } })
    }),
  )
  return calls
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Project folder (#162)', () => {
  it('attaches a folder path and shows it with a detach action', async () => {
    const calls = stubRepo(null)
    render(<ProjectFolder projectId={PROJECT_ID} />)
    const input = await screen.findByLabelText('Project folder path')
    expect(screen.getByText(/never changes files or runs code/u)).toBeTruthy()
    fireEvent.change(input, { target: { value: `  ${ROOT}  ` } })
    fireEvent.click(screen.getByRole('button', { name: 'Attach' }))
    expect(await screen.findByText(ROOT)).toBeTruthy()
    expect(calls).toContainEqual({ method: 'PUT', body: { rootPath: ROOT } })

    fireEvent.click(screen.getByRole('button', { name: 'Detach' }))
    await screen.findByLabelText('Project folder path')
    expect(calls.at(-1)).toEqual({ method: 'DELETE' })
  })

  it('shows the sidecar reason when a folder cannot be attached', async () => {
    stubRepo(null, 'The project folder does not exist.')
    render(<ProjectFolder projectId={PROJECT_ID} />)
    fireEvent.change(await screen.findByLabelText('Project folder path'), {
      target: { value: '/nope' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Attach' }))
    await waitFor(() => expect(screen.getByText('The project folder does not exist.')).toBeTruthy())
  })

  it('disables Attach until a path is typed', async () => {
    stubRepo(null)
    render(<ProjectFolder projectId={PROJECT_ID} />)
    await screen.findByLabelText('Project folder path')
    expect(screen.getByRole('button', { name: 'Attach' })).toHaveProperty('disabled', true)
  })
})
