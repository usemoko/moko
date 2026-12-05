import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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

  it('disables Undo while it runs and says when it failed', async () => {
    let fail: (error: Error) => void = () => undefined
    const onUndoNote = vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          fail = reject
        }),
    )
    render(
      <ConversationView
        messages={[assistant(false)]}
        streamText={undefined}
        streaming={false}
        accounts={[]}
        onUndoNote={onUndoNote}
      />,
    )

    const undo = screen.getByRole('button', { name: 'Undo' })
    fireEvent.click(undo)
    expect((undo as HTMLButtonElement).disabled).toBe(true)
    fail(new Error('sidecar offline'))
    const cue = screen.getByRole('status', { name: 'Noted' })
    await waitFor(() => expect(cue.textContent).toContain("Couldn't undo: sidecar offline"))
    expect((screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement).disabled).toBe(false)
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

function profileAssistant(note: Record<string, unknown>) {
  return {
    role: 'assistant' as const,
    text: 'Got it.',
    createdAt: 2,
    provider: 'anthropic',
    account: 'account',
    model: 'model',
    notes: [
      {
        id: NOTE_ID,
        kind: 'profile-entry' as const,
        entryId: 'abcd1234',
        entryKind: 'stated' as const,
        text: 'Writes Go services',
        disclosure: true,
        undone: false,
        ...note,
      },
    ],
  }
}

describe('Noted cue for Learner profile notes (#140)', () => {
  it('shows the captured entry with the first-entry disclosure and undoes it in one click', () => {
    const onUndoNote = vi.fn()
    render(
      <ConversationView
        messages={[profileAssistant({})]}
        streamText={undefined}
        streaming={false}
        accounts={[]}
        onUndoNote={onUndoNote}
      />,
    )
    const cue = screen.getByRole('status', { name: 'Noted' })
    expect(cue.textContent).toContain('Noted · Added to your profile: Writes Go services')
    expect(cue.textContent).toContain('goes to your selected provider account with every turn')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(onUndoNote).toHaveBeenCalledWith(NOTE_ID)
  })

  it('describes a merge without repeating the disclosure', () => {
    render(
      <ConversationView
        messages={[
          profileAssistant({ kind: 'profile-merge', entryKind: 'observed', disclosure: false }),
        ]}
        streamText={undefined}
        streaming={false}
        accounts={[]}
        onUndoNote={vi.fn()}
      />,
    )
    const cue = screen.getByRole('status', { name: 'Noted' })
    expect(cue.textContent).toContain('Merged profile entries into: Writes Go services')
    expect(cue.textContent).not.toContain('every turn')
  })
})
