import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { setAgentAuthState } from '../src/lib/agent-auth/state'
import {
  CHAT_ID,
  installGroundedSidecar,
  openProjectChat,
  PROJECT_ID,
  SELECTION_OPENAI,
  SOURCE_ID,
  sseFrame,
} from './grounded-chat-helpers'

/**
 * Grounded Project chat: confirmation-required then retry (#97).
 */

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
})

function confirmationFrames(): string[] {
  return [
    sseFrame('confirmation-required', {
      projectId: PROJECT_ID,
      provider: 'openai',
      account: 'oai-1',
      dataKind: 'source-excerpts',
      recipient: 'OpenAI (learner@openai.example)',
      trainingNote:
        'Excerpts may be used under this account’s training / retention policy. You can opt out of grounded turns.',
    }),
    sseFrame('done', {
      text: 'From page 12, a basis is a linearly independent spanning set.',
      provider: 'openai',
      account: 'oai-1',
      model: 'gpt-5',
      grounding: {
        kind: 'grounded',
        sources: [{ sourceId: SOURCE_ID, name: 'LA notes.pdf', page: 12 }],
      },
    }),
  ]
}

async function sendBasisQuestion(): Promise<void> {
  await openProjectChat()
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'What is a basis?' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
}

function expectConfirmationCopy(panel: HTMLElement): void {
  expect(within(panel).getByText(/OpenAI \(learner@openai.example\)/u)).toBeTruthy()
  expect(
    within(panel).getByText(
      /Relevant source excerpts from this Project will be included with your message[\s\S]*data kind: source excerpts/iu,
    ),
  ).toBeTruthy()
  expect(within(panel).getByText(/training \/ retention/iu)).toBeTruthy()
  expect(within(panel).getByText(/opt out/iu)).toBeTruthy()
}

function expectConfirmRetryPosts(posts: { method: string; path: string; body: unknown }[]): void {
  const confirmPosts = posts.filter(
    (p) => p.method === 'POST' && p.path === `/projects/${PROJECT_ID}/grounding-confirmations`,
  )
  expect(confirmPosts).toHaveLength(1)
  expect(confirmPosts[0]?.body).toEqual({ provider: 'openai', account: 'oai-1' })
  const chatPosts = posts.filter((p) => p.path === '/chat' && p.method === 'POST')
  expect(chatPosts).toHaveLength(2)
  expect(chatPosts[0]?.body).toEqual({ chatId: CHAT_ID, text: 'What is a basis?' })
  expect(chatPosts[1]?.body).toEqual({ chatId: CHAT_ID, text: 'What is a basis?' })
  expect(posts.some((p) => p.path === '/auth/selection')).toBe(false)
}

describe('Grounded chat confirmation', () => {
  beforeEach(() => {
    setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
  })

  it('renders confirmation-required and confirms then retries the same text', async () => {
    const { posts } = installGroundedSidecar({
      selection: SELECTION_OPENAI,
      chatFrames: confirmationFrames(),
    })

    await sendBasisQuestion()

    const panel = await screen.findByRole('region', { name: 'Grounding confirmation' })
    expectConfirmationCopy(panel)
    expect(screen.getByLabelText('Message')).toHaveProperty('value', 'What is a basis?')

    fireEvent.click(within(panel).getByRole('button', { name: 'Confirm and send' }))

    await waitFor(() => {
      expect(
        screen.getByText(/From page 12, a basis is a linearly independent spanning set/u),
      ).toBeTruthy()
    })

    expectConfirmRetryPosts(posts)
    const grounded = screen.getByLabelText('Grounded sources')
    expect(within(grounded).getByText('LA notes.pdf · p. 12')).toBeTruthy()
  })
})
