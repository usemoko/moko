import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { FocusRecap } from '../src/components/focus-recap'
import {
  ACTIVITY_AT,
  ATTEMPT_ID,
  baseRecap,
  CHAT_A,
  GENERATED_AT,
  expandClaim,
  installFocusFetch,
  jsonResponse,
  renderWithPanel,
  WIRE_NULL,
} from './focus-recap-helpers'
import type { FocusPayload } from './focus-recap-helpers'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const ATTEMPT_INSPECT = {
  attemptId: ATTEMPT_ID,
  problemId: '770e8400-e29b-41d4-a716-446655440020',
  statement: 'Differentiate a polynomial.',
  response: 'I applied the power rule term by term.',
  classification: 'independent' as const,
  help: [
    {
      kind: 'clarification' as const,
      text: 'The power rule applies to each term separately.',
      createdAt: ACTIVITY_AT,
    },
  ],
  feedback: {
    text: 'Solid independent use of the power rule.',
    provider: 'anthropic',
    account: 'acct-1',
    model: 'claude-sonnet-4-5',
  },
  corrections: [
    {
      id: '880e8400-e29b-41d4-a716-446655440030',
      text: 'Correction: one term needed the chain rule.',
      provider: 'openai',
      account: 'acct-2',
      model: 'gpt-5',
      createdAt: GENERATED_AT,
    },
  ],
}

function installInspectFetch(options: {
  byChat: Map<string, FocusPayload>
  onInspect?: (attemptId: string) => void
  attempt?: unknown
}) {
  const base = installFocusFetch({ byChat: options.byChat })
  const prior = base.fetchMock.getMockImplementation()
  base.fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
    const path =
      typeof input === 'string'
        ? new URL(input, 'http://127.0.0.1:8788').pathname
        : input instanceof URL
          ? new URL(input.href, 'http://127.0.0.1:8788').pathname
          : new URL(input.url, 'http://127.0.0.1:8788').pathname
    const match = /^\/chats\/(?<chatId>[^/]+)\/focus\/attempts\/(?<attemptId>[^/]+)$/u.exec(path)
    if (match?.groups?.attemptId) {
      options.onInspect?.(match.groups.attemptId)
      if (match.groups.attemptId === ATTEMPT_ID) {
        return jsonResponse({ attempt: options.attempt ?? ATTEMPT_INSPECT })
      }
      return jsonResponse({ error: 'unknown attempt' }, 404)
    }
    return prior ? prior(input, init) : jsonResponse({ error: 'unhandled' }, 500)
  })
  return base
}

describe('FocusRecap inspect in place', () => {
  it('loads problem, response, help, feedback and corrections without leaving the recap', async () => {
    const byChat = new Map([[CHAT_A, baseRecap(CHAT_A)]])
    const inspected: string[] = []
    installInspectFetch({
      byChat,
      onInspect: (id) => inspected.push(id),
    })
    renderWithPanel(<FocusRecap chatId={CHAT_A} />)
    const root = await screen.findByTestId('focus-recap')
    await waitFor(() => {
      expect(within(root).getByText(/You differentiated a polynomial independently/u)).toBeTruthy()
    })
    expandClaim()
    fireEvent.click(within(root).getByRole('button', { name: 'Inspect attempt 1' }))
    const panel = await screen.findByTestId('focus-attempt-inspect')
    expect(within(panel).getByText(/Differentiate a polynomial/u)).toBeTruthy()
    expect(within(panel).getByText(/power rule term by term/u)).toBeTruthy()
    expect(within(panel).getByText(/power rule applies to each term/u)).toBeTruthy()
    expect(within(panel).getByText(/Solid independent use of the power rule/u)).toBeTruthy()
    expect(within(panel).getByText(/one term needed the chain rule/u)).toBeTruthy()
    expect(inspected).toEqual([ATTEMPT_ID])
  })

  it('shows the Attempt outcome and misconception note beside the Correction that amends them', async () => {
    const byChat = new Map([[CHAT_A, baseRecap(CHAT_A)]])
    installInspectFetch({
      byChat,
      attempt: {
        ...ATTEMPT_INSPECT,
        feedback: {
          ...ATTEMPT_INSPECT.feedback,
          outcome: 'partial',
          misconception: 'Treats the chain rule as optional.',
        },
        corrections: [{ ...ATTEMPT_INSPECT.corrections[0]!, outcome: 'solved' }],
      },
    })
    renderWithPanel(<FocusRecap chatId={CHAT_A} />)
    const root = await screen.findByTestId('focus-recap')
    await waitFor(() => {
      expect(within(root).getByText(/You differentiated a polynomial independently/u)).toBeTruthy()
    })
    expandClaim()
    fireEvent.click(within(root).getByRole('button', { name: 'Inspect attempt 1' }))
    const panel = await screen.findByTestId('focus-attempt-inspect')

    const feedback = within(panel).getByRole('group', { name: 'Feedback' })
    expect(within(feedback).getByText('Outcome: Partial')).toBeTruthy()
    expect(
      within(feedback).getByText(/Misconception: Treats the chain rule as optional/u),
    ).toBeTruthy()
    const corrections = within(panel).getByRole('group', { name: 'Corrections' })
    expect(within(corrections).getByText(/one term needed the chain rule/u)).toBeTruthy()
    expect(within(corrections).getByText('Outcome amended: Solved')).toBeTruthy()
  })

  it('shows no outcome for attempts recorded before outcomes existed', async () => {
    const byChat = new Map([[CHAT_A, baseRecap(CHAT_A)]])
    installInspectFetch({ byChat })
    renderWithPanel(<FocusRecap chatId={CHAT_A} />)
    const root = await screen.findByTestId('focus-recap')
    await waitFor(() => {
      expect(within(root).getByText(/You differentiated a polynomial independently/u)).toBeTruthy()
    })
    expandClaim()
    fireEvent.click(within(root).getByRole('button', { name: 'Inspect attempt 1' }))
    const panel = await screen.findByTestId('focus-attempt-inspect')
    expect(within(panel).getByText(/Solid independent use of the power rule/u)).toBeTruthy()
    expect(within(panel).queryByText(/Outcome/u)).toBeNull()
    expect(within(panel).queryByText(/Misconception/u)).toBeNull()
  })
})

describe('FocusRecap discuss in chat', () => {
  it('attaches claim and attempt ids without sending a turn', async () => {
    const byChat = new Map([[CHAT_A, baseRecap(CHAT_A)]])
    installInspectFetch({ byChat })
    const onDiscussClaim = vi.fn()
    render(<FocusRecap chatId={CHAT_A} onDiscussClaim={onDiscussClaim} />)
    const root = await screen.findByTestId('focus-recap')
    await waitFor(() => {
      expect(within(root).getByText(/You differentiated a polynomial independently/u)).toBeTruthy()
    })
    fireEvent.click(within(root).getByRole('button', { name: 'Discuss claim' }))
    expect(onDiscussClaim).toHaveBeenCalledTimes(1)
    expect(onDiscussClaim).toHaveBeenCalledWith({
      claimText: 'You differentiated a polynomial independently.',
      attemptIds: [ATTEMPT_ID],
    })
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
    const postCalls = vi.mocked(globalThis.fetch).mock.calls.filter((call) => {
      const input = call[0]
      const init = call[1]
      const path =
        typeof input === 'string'
          ? new URL(input, 'http://127.0.0.1:8788').pathname
          : input instanceof URL
            ? input.pathname
            : new URL(input.url, 'http://127.0.0.1:8788').pathname
      const method = (init?.method ?? 'GET').toUpperCase()
      return path === '/chat' && method === 'POST'
    })
    expect(postCalls).toHaveLength(0)
  })
})

describe('FocusRecap uncertain claim label', () => {
  it('marks uncertain claims in the list', async () => {
    const recap = baseRecap(CHAT_A, {
      claims: [
        {
          text: 'Evidence is mixed on the chain rule step.',
          attemptIds: [ATTEMPT_ID],
          uncertain: true,
        },
      ],
      nextStep: WIRE_NULL,
    })
    installInspectFetch({ byChat: new Map([[CHAT_A, recap]]) })
    render(<FocusRecap chatId={CHAT_A} />)
    const root = await screen.findByTestId('focus-recap')
    await waitFor(() => {
      expect(within(root).getByText(/Evidence is mixed/u)).toBeTruthy()
    })
    expect(within(root).getByText('Uncertain')).toBeTruthy()
  })
})
