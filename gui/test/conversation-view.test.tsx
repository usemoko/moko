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
  it('places the Markdown copy button at the assistant message corner', () => {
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
    const message = copy.closest('[data-slot="message"]')
    expect(message?.querySelector('.markdown-prose')).toBeTruthy()
    expect(copy.className).toContain('group-hover/message:opacity-100')
    expect(copy.className).toContain('group-focus-within/message:opacity-100')
  })
})
