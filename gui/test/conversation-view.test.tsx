import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

const navigation = vi.hoisted(() => ({ path: vi.fn() }))

vi.mock('../src/lib/navigation', () => ({
  useAppNavigation: () => ({ path: navigation.path }),
}))

import { ConversationView } from '../src/components/conversation-view'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('ConversationView', () => {
  it('keeps the Markdown copy button beside model details', () => {
    render(
      <ConversationView
        messages={[
          {
            role: 'assistant',
            text: '**Answer**',
            createdAt: 1,
            provider: 'openai',
            account: 'account',
            model: 'model',
          },
        ]}
        streamText={undefined}
        streaming={false}
        accounts={[]}
      />,
    )

    const copy = screen.getByRole('button', { name: 'Copy message as Markdown' })
    const details = screen.getByRole('button', { name: /Model details:/ })
    const row = copy.closest('.justify-end')
    expect(row?.contains(details)).toBe(true)
  })
})
