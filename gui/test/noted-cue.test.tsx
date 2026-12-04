import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

const navigation = vi.hoisted(() => ({ path: vi.fn() }))

vi.mock('../src/lib/navigation', () => ({
  useAppNavigation: () => ({ path: navigation.path }),
}))

import { ConversationView } from '../src/components/conversation-view'

const NOTE_ID = '11111111-1111-4111-8111-111111111111'

function assistant(undone: boolean) {
  return {
    role: 'assistant' as const,
    text: 'Got it — I will quiz you first from now on.',
    createdAt: 2,
    provider: 'anthropic',
    account: 'account',
    model: 'model',
    notes: [
      {
        id: NOTE_ID,
        kind: 'override' as const,
        scope: 'project' as const,
        dial: 'questioning' as const,
        level: 'medium',
        undone,
      },
    ],
  }
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('Noted cue (#136)', () => {
  it('shows what was noted and undoes it in one click', () => {
    const onUndoNote = vi.fn()
    render(
      <ConversationView
        messages={[
          { role: 'user', text: 'From now on, quiz me first.', createdAt: 1 },
          assistant(false),
        ]}
        streamText={undefined}
        streaming={false}
        accounts={[]}
        onUndoNote={onUndoNote}
      />,
    )

    const cue = screen.getByRole('status', { name: 'Noted' })
    expect(cue.textContent).toContain('Noted · Check questions: Medium in this Project')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(onUndoNote).toHaveBeenCalledWith(NOTE_ID)
  })

  it('shows an undone note without an undo button', () => {
    render(
      <ConversationView
        messages={[assistant(true)]}
        streamText={undefined}
        streaming={false}
        accounts={[]}
        onUndoNote={vi.fn()}
      />,
    )

    expect(screen.getByRole('status', { name: 'Noted' }).textContent).toContain('Undone')
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })
})
