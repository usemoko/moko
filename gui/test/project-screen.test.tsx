import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { PracticeBanner } from '../src/components/focus/practice-banner'
import { ProjectFocusRecap } from '../src/components/project-focus-recap'
import {
  ACTIVITY_AT,
  expandClaim,
  GENERATED_AT,
  jsonResponse,
  renderWithPanel,
  sseResponse,
} from './focus-recap-helpers'

const PROJECT_ID = '770e8400-e29b-41d4-a716-446655440070'
const ATTEMPT_ID = '660e8400-e29b-41d4-a716-446655440009'
const CLAIM_BEFORE = 'Before refresh: computed eigenvalues.'
const CLAIM_AFTER = 'After refresh: diagonalized a matrix.'

function payload(claim: string) {
  return {
    focus: {
      projectId: PROJECT_ID,
      goal: 'Diagonalize matrices.',
      activity: { kind: 'attempt', text: 'Submitted an attempt.', createdAt: ACTIVITY_AT },
      claims: [{ text: claim, attemptIds: [ATTEMPT_ID], work: 'independent', role: 'progress' }],
      nextStep: { kind: 'fresh-problem', text: 'Try a 3x3 problem.' },
      generatedAt: GENERATED_AT,
    },
  }
}

function installFetch(options: { holdRefresh?: Promise<void> } = {}) {
  let refreshed = false
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input, 'http://127.0.0.1:8788')
      const method = init?.method ?? 'GET'
      if (method === 'POST' && url.pathname.endsWith('/focus/refresh')) {
        await options.holdRefresh
        refreshed = true
        return sseResponse([{ event: 'done', data: {} }])
      }
      if (url.pathname === `/projects/${PROJECT_ID}/focus`) {
        return jsonResponse(payload(refreshed ? CLAIM_AFTER : CLAIM_BEFORE))
      }
      return jsonResponse({ error: 'unhandled' }, 500)
    }),
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Project screen', () => {
  it('renders the goal in the Goal section and starts practice from Next step', async () => {
    installFetch()
    const onPractice = vi.fn()
    renderWithPanel(<ProjectFocusRecap projectId={PROJECT_ID} onPractice={onPractice} />)
    const goal = await screen.findByRole('region', { name: 'Goal' })
    expect(within(goal).getByText('Diagonalize matrices.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Start a problem' }))
    expect(onPractice).toHaveBeenCalledTimes(1)
  })

  it('expands a claim to show its attempts', async () => {
    installFetch()
    renderWithPanel(<ProjectFocusRecap projectId={PROJECT_ID} />)
    await screen.findByText(CLAIM_BEFORE)
    expect(screen.queryByRole('button', { name: 'Inspect attempt 1' })).toBeNull()
    expandClaim()
    expect(screen.getByRole('button', { name: 'Inspect attempt 1' })).toBeTruthy()
  })

  it('keeps old claims visible while refreshing', async () => {
    let release: () => void = () => undefined
    installFetch({ holdRefresh: new Promise<void>((resolve) => (release = resolve)) })
    renderWithPanel(<ProjectFocusRecap projectId={PROJECT_ID} />)
    await screen.findByText(CLAIM_BEFORE)
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await screen.findByText('Refreshing…')
    expect(screen.getByText(CLAIM_BEFORE)).toBeTruthy()
    release()
    await waitFor(() => expect(screen.getByText(CLAIM_AFTER)).toBeTruthy())
  })

  it('shows the practice banner and disables Discuss and Refresh', async () => {
    installFetch()
    renderWithPanel(
      <>
        <PracticeBanner onReturn={() => undefined} />
        <ProjectFocusRecap projectId={PROJECT_ID} onDiscussClaim={vi.fn()} blockedByPractice />
      </>,
    )
    await screen.findByText(CLAIM_BEFORE)
    expect(screen.getByText('Practice in progress')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Return to problem' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Refresh' })).toHaveProperty('disabled', true)
    expandClaim()
    const discuss = screen.getByRole('button', { name: 'Discuss claim' })
    expect(discuss).toHaveProperty('disabled', true)
    expect(discuss.getAttribute('title')).toBe('Leave or finish your problem first')
  })
})
