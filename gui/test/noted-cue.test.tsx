import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

vi.mock('../src/lib/navigation', () => ({
  useAppNavigation: () => ({ path: vi.fn() }),
}))

import { ConversationView } from '../src/components/conversation-view'
import { handleChatEvent } from '../src/lib/chat'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const NOTED = {
  kind: 'profile-entry',
  noteId: 'note1234',
  entryId: 'entry123',
  entryKind: 'stated',
  text: 'Writes Go services',
  disclosure: true,
} as const

function renderNoted(noted: Record<string, unknown>) {
  render(
    <ConversationView
      messages={[
        {
          role: 'assistant',
          text: 'Got it.',
          createdAt: 1,
          provider: 'anthropic',
          account: 'a1',
          model: 'm',
          noted: noted as typeof NOTED,
        },
      ]}
      streamText={undefined}
      streaming={false}
      accounts={[]}
    />,
  )
}

describe('Noted cue (#140)', () => {
  it('shows the recorded entry with the first-entry disclosure and undoes it in one request', async () => {
    const requests: { method: string; path: string }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const raw =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        requests.push({ method: init?.method ?? 'GET', path: new URL(raw).pathname })
        return new Response(
          JSON.stringify({
            paused: false,
            entries: [],
            statedCap: 12,
            observedCap: 8,
            pruneRequired: false,
          }),
          { headers: { 'Content-Type': 'application/json' } },
        )
      }),
    )
    renderNoted(NOTED)
    expect(screen.getByText('Noted: Writes Go services')).toBeTruthy()
    expect(screen.getByText(/goes to your selected provider account with every turn/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(screen.getByText(/Undone/)).toBeTruthy())
    expect(requests).toEqual([{ method: 'DELETE', path: '/profile/notes/note1234' }])
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  it('renders a merge note and hides Undo once the note was undone', () => {
    renderNoted({ ...NOTED, kind: 'profile-merge', disclosure: false, undone: true })
    expect(screen.getByText('Merged profile entries: Writes Go services · Undone')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    expect(screen.queryByText(/with every turn/)).toBeNull()
  })

  it('passes a noted frame from the chat stream to its handler without ending the turn', () => {
    const onNoted = vi.fn()
    const ended = handleChatEvent(
      { event: 'noted', data: JSON.stringify(NOTED) },
      { onDelta: vi.fn(), onDone: vi.fn(), onError: vi.fn(), onNoted },
    )
    expect(ended).toBe(false)
    expect(onNoted).toHaveBeenCalledWith(NOTED)
  })
})
