import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

const navigation = vi.hoisted(() => ({ path: vi.fn() }))

vi.mock('../src/lib/navigation', () => ({
  useAppNavigation: () => ({ path: navigation.path }),
}))

import { ConversationView } from '../src/components/conversation-view'
import type { ChatMessage } from '../src/lib/chat'

const CHAT_ID = '550e8400-e29b-41d4-a716-446655440000'
const NOTE_ID = '770e8400-e29b-41d4-a716-446655440020'
const ATTEMPTS = ['660e8400-e29b-41d4-a716-446655440010', '660e8400-e29b-41d4-a716-446655440011']

const NOTE = {
  id: NOTE_ID,
  tag: 'log-replication',
  dial: 'hint_start',
  from: 'method',
  to: 'worked_step',
  reason: 'sticking-point',
  attemptIds: ATTEMPTS,
  undone: false,
} as const

function assistant(adaptations: (typeof NOTE)[]): ChatMessage {
  return {
    role: 'assistant',
    text: 'Here is the next idea.',
    createdAt: 1,
    provider: 'anthropic',
    account: 'account',
    model: 'model',
    adaptations: [...adaptations],
  }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('adaptation note', () => {
  it('says what changed, why and on which attempts, and undo restores the earlier level', async () => {
    const requests: { method: string; path: string }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        requests.push({ method: init?.method ?? 'GET', path: new URL(input).pathname })
        return Response.json({ ...NOTE, undone: true })
      }),
    )

    render(
      <ConversationView
        chatId={CHAT_ID}
        messages={[assistant([NOTE])]}
        streamText={undefined}
        streaming={false}
        accounts={[]}
      />,
    )

    const note = screen.getByRole('note', { name: 'Teaching adapted' })
    expect(note.textContent).toContain(
      'Hints on log replication will start with a worked step, because of these 2 attempts',
    )
    expect(note.textContent).toContain('2 of your last 3 attempts were partial or not yet')

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))

    await waitFor(() => {
      expect(note.textContent).toContain('Undone. Hints on log replication stay at the method')
    })
    expect(requests).toEqual([
      { method: 'POST', path: `/chats/${CHAT_ID}/adaptations/${NOTE_ID}/undo` },
    ])
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  it('links to the attempts it cites', () => {
    const onInspectAttempt = vi.fn()
    render(
      <ConversationView
        chatId={CHAT_ID}
        messages={[assistant([NOTE])]}
        streamText={undefined}
        streaming={false}
        accounts={[]}
        onInspectAttempt={onInspectAttempt}
      />,
    )

    const note = screen.getByRole('note', { name: 'Teaching adapted' })
    fireEvent.click(within(note).getByRole('button', { name: 'Inspect attempt 2' }))
    expect(onInspectAttempt).toHaveBeenCalledWith(ATTEMPTS[1], 2)
  })

  it('describes a Demonstrated step back and a Correction revert', () => {
    render(
      <ConversationView
        chatId={CHAT_ID}
        messages={[
          assistant([
            {
              ...NOTE,
              tag: 'leader-election',
              dial: 'guidance',
              from: 'guided_problem',
              to: 'independent_problem',
              reason: 'demonstrated',
            } as unknown as typeof NOTE,
            {
              ...NOTE,
              from: 'worked_step',
              to: 'method',
              reason: 'correction',
              undone: true,
            } as unknown as typeof NOTE,
          ]),
        ]}
        streamText={undefined}
        streaming={false}
        accounts={[]}
      />,
    )

    const [demonstrated, corrected] = screen.getAllByRole('note', { name: 'Teaching adapted' })
    expect(demonstrated!.textContent).toContain(
      'Problems on leader election will be independent problems',
    )
    expect(demonstrated!.textContent).toContain('your last 2 attempts were solved independently')
    expect(corrected!.textContent).toContain('Hints on log replication will start with the method')
    expect(corrected!.textContent).toContain('a correction changed the evidence')
    expect(corrected!.textContent).toContain('Undone.')
  })
})
