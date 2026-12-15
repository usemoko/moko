import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { ProjectFocusRecap } from '../src/components/project-focus-recap'
import { WorkspaceProvider } from '../src/lib/workspace'
import {
  ACTIVITY_AT,
  expandClaim,
  GENERATED_AT,
  jsonResponse,
  renderWithPanel,
  sseResponse,
} from './focus-recap-helpers'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const PROJECT_ID = '770e8400-e29b-41d4-a716-446655440070'
const ORIGIN_PROJECT_ID = '770e8400-e29b-41d4-a716-446655440071'
const LOCAL_ATTEMPT_ID = '660e8400-e29b-41d4-a716-446655440009'
const REUSED_ATTEMPT_ID = '660e8400-e29b-41d4-a716-446655440010'
const CHAT_ID = '550e8400-e29b-41d4-a716-446655440001'
const ORIGIN_LABEL = 'Replica systems lab'

const ATTEMPT_INSPECT = {
  attemptId: REUSED_ATTEMPT_ID,
  problemId: '880e8400-e29b-41d4-a716-446655440020',
  statement: 'Name two causes of stale reads across replicas.',
  response: 'Replication lag and a non-linearizable read path.',
  classification: 'assisted',
  help: [
    {
      kind: 'hint',
      text: 'Think about when a follower has not caught up.',
      createdAt: ACTIVITY_AT,
    },
  ],
  feedback: {
    text: 'Clear reasoning about lag and read paths.',
    provider: 'anthropic',
    account: 'acct-1',
    model: 'claude-sonnet-4-5',
  },
  corrections: [
    {
      id: '990e8400-e29b-41d4-a716-446655440030',
      text: 'Correction: also mention client-side caching.',
      provider: 'openai',
      account: 'acct-2',
      model: 'gpt-5',
      createdAt: GENERATED_AT,
    },
  ],
}

function projectFocusPayload(nextStepKind = 'fresh-problem') {
  return {
    projectId: PROJECT_ID,
    goal: 'Explain stale reads in replicated systems.',
    activity: {
      kind: 'attempt',
      text: 'Submitted an assisted attempt on stale reads.',
      createdAt: ACTIVITY_AT,
    },
    claims: [
      {
        text: 'Named replication lag as a cause of stale reads.',
        attemptIds: [LOCAL_ATTEMPT_ID, REUSED_ATTEMPT_ID],
        work: 'assisted',
        role: 'progress',
        reuseOrigins: [
          {
            attemptId: REUSED_ATTEMPT_ID,
            projectId: ORIGIN_PROJECT_ID,
            projectLabel: ORIGIN_LABEL,
          },
        ],
      },
    ],
    nextStep: {
      kind: nextStepKind,
      text: 'Try a fresh problem on read-your-writes.',
      ...(nextStepKind === 'resume' ? { chatId: CHAT_ID } : {}),
    },
    generatedAt: GENERATED_AT,
  }
}

function installProjectFocusFetch(
  options: {
    nextStepKind?: string
    refreshFrames?: { event: string; data: unknown }[]
  } = {},
) {
  const calls: { method: string; path: string }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(input instanceof Request ? input.url : input, 'http://127.0.0.1:8788')
        .pathname
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
      if (method === 'GET' && path === '/chats') return jsonResponse({ chats: [] })
      if (method === 'GET' && path === '/projects') return jsonResponse({ projects: [] })
      calls.push({ method, path })
      if (method === 'GET' && path === `/projects/${PROJECT_ID}/focus`) {
        return jsonResponse({ focus: projectFocusPayload(options.nextStepKind) })
      }
      if (
        method === 'GET' &&
        path === `/projects/${PROJECT_ID}/focus/attempts/${REUSED_ATTEMPT_ID}`
      ) {
        return jsonResponse({ attempt: ATTEMPT_INSPECT })
      }
      if (method === 'POST' && path === `/projects/${PROJECT_ID}/focus/refresh`) {
        return sseResponse(options.refreshFrames ?? [{ event: 'done', data: {} }])
      }
      return jsonResponse({ error: `unhandled ${method} ${path}` }, 500)
    }),
  )
  return calls
}

describe('ProjectFocusRecap reused evidence', () => {
  it('labels the reused citation and opens that exact attempt in place', async () => {
    const calls = installProjectFocusFetch()
    renderWithPanel(<ProjectFocusRecap projectId={PROJECT_ID} />)
    await screen.findByText('Named replication lag as a cause of stale reads.')
    expandClaim()
    const reuseButton = await screen.findByRole('button', {
      name: 'Inspect attempt 2 from Replica systems lab',
    })
    expect(screen.getByRole('button', { name: 'Inspect attempt 1' })).toBeTruthy()
    expect(calls).toEqual([{ method: 'GET', path: `/projects/${PROJECT_ID}/focus` }])
    fireEvent.click(reuseButton)
    const panel = await screen.findByTestId('focus-attempt-inspect')
    expect(within(panel).getByText(/Name two causes of stale reads/u)).toBeTruthy()
    expect(within(panel).getByText(/Replication lag and a non-linearizable/u)).toBeTruthy()
    expect(within(panel).getByText(/follower has not caught up/u)).toBeTruthy()
    expect(within(panel).getByText(/Clear reasoning/u)).toBeTruthy()
    expect(within(panel).getByText(/client-side caching/u)).toBeTruthy()
    expect(within(panel).getByText('From project: Replica systems lab')).toBeTruthy()
    expect(within(panel).getByText('Response · assisted')).toBeTruthy()
    expect(screen.getByRole('complementary', { name: 'Attempt 2' })).toBeTruthy()
    expect(calls).toEqual([
      { method: 'GET', path: `/projects/${PROJECT_ID}/focus` },
      { method: 'GET', path: `/projects/${PROJECT_ID}/focus/attempts/${REUSED_ATTEMPT_ID}` },
    ])
    fireEvent.click(screen.getByRole('button', { name: 'Close panel' }))
    await waitFor(() => expect(screen.queryByTestId('focus-attempt-inspect')).toBeNull())
  })
})

describe('ProjectFocusRecap discuss callback', () => {
  it('emits scope project-focus with claim text and attempt ids without sending', async () => {
    const calls = installProjectFocusFetch()
    const onDiscussClaim = vi.fn()
    render(<ProjectFocusRecap projectId={PROJECT_ID} onDiscussClaim={onDiscussClaim} />, {
      wrapper: WorkspaceProvider,
    })
    await screen.findByText('Named replication lag as a cause of stale reads.')
    fireEvent.click(screen.getByRole('button', { name: 'Discuss claim' }))
    expect(onDiscussClaim).toHaveBeenCalledTimes(1)
    expect(onDiscussClaim).toHaveBeenCalledWith({
      scope: 'project-focus',
      claimText: 'Named replication lag as a cause of stale reads.',
      attemptIds: [LOCAL_ATTEMPT_ID, REUSED_ATTEMPT_ID],
    })
    expect(calls).toEqual([{ method: 'GET', path: `/projects/${PROJECT_ID}/focus` }])
  })
})

describe('ProjectFocusRecap practice and resume callbacks', () => {
  it('offers Start a problem for fresh-problem when onPractice is set', async () => {
    installProjectFocusFetch()
    const onPractice = vi.fn()
    render(<ProjectFocusRecap projectId={PROJECT_ID} onPractice={onPractice} />, {
      wrapper: WorkspaceProvider,
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Start a problem' }))
    expect(onPractice).toHaveBeenCalledTimes(1)
  })

  it('offers Resume practice for resume when onResume is set', async () => {
    installProjectFocusFetch({ nextStepKind: 'resume' })
    const onResume = vi.fn()
    render(<ProjectFocusRecap projectId={PROJECT_ID} onResume={onResume} />, {
      wrapper: WorkspaceProvider,
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Resume practice' }))
    expect(onResume).toHaveBeenCalledTimes(1)
    expect(onResume).toHaveBeenCalledWith(CHAT_ID)
  })
})

it('blocks refresh while a practice draft is active', async () => {
  const calls = installProjectFocusFetch()
  render(<ProjectFocusRecap projectId={PROJECT_ID} blockedByPractice />, {
    wrapper: WorkspaceProvider,
  })
  await screen.findByText('Named replication lag as a cause of stale reads.')
  expect(screen.getByRole('button', { name: 'Refresh progress' })).toHaveProperty('disabled', true)
  expect(calls).toEqual([{ method: 'GET', path: `/projects/${PROJECT_ID}/focus` }])
})

describe('ProjectFocusRecap reuse confirmation from refresh SSE', () => {
  it('forwards confirmation-required reused-attempts to onReuseConfirmation', async () => {
    const payload = {
      projectId: PROJECT_ID,
      provider: 'anthropic',
      account: 'acct-1',
      dataKind: 'reused-attempts' as const,
      originProjects: [ORIGIN_LABEL],
      recipient: 'Anthropic (learner@example.com)',
      trainingNote: 'Reused attempts may be used under this account’s policy.',
    }
    const calls = installProjectFocusFetch({
      refreshFrames: [{ event: 'confirmation-required', data: payload }],
    })
    const onReuseConfirmation = vi.fn()
    render(<ProjectFocusRecap projectId={PROJECT_ID} onReuseConfirmation={onReuseConfirmation} />, {
      wrapper: WorkspaceProvider,
    })
    await screen.findByText('Named replication lag as a cause of stale reads.')
    fireEvent.click(screen.getByRole('button', { name: 'Refresh progress' }))
    await waitFor(() => {
      expect(onReuseConfirmation).toHaveBeenCalledTimes(1)
    })
    expect(onReuseConfirmation).toHaveBeenCalledWith(payload)
    expect(calls).toEqual([
      { method: 'GET', path: `/projects/${PROJECT_ID}/focus` },
      { method: 'POST', path: `/projects/${PROJECT_ID}/focus/refresh` },
    ])
  })
})
