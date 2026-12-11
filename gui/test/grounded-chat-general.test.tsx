import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { setAgentAuthState } from '../src/lib/agent-auth/state'
import {
  ANTHROPIC,
  CHAT_ID,
  installGroundedSidecar,
  KIMI,
  OPENAI_OAUTH,
  openProjectChat,
  PROJECT_ID,
  SELECTION_ANTHROPIC,
  SELECTION_OPENAI,
  SOURCE_ID,
  sseFrame,
} from './grounded-chat-helpers'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
})

function generalHelpFrames(): string[] {
  return [
    sseFrame('grounding-unavailable', {
      projectId: PROJECT_ID,
      provider: 'anthropic',
      account: 'anth-1',
      eligibleAccounts: [OPENAI_OAUTH, KIMI],
    }),
    sseFrame('done', {
      text: 'Generally, a basis spans and is independent.',
      provider: 'anthropic',
      account: 'anth-1',
      model: 'claude-sonnet-4-5',
      grounding: { kind: 'general-help', sources: [] },
    }),
  ]
}

function citationFrames(): string[] {
  return [
    sseFrame('done', {
      text: 'The null space is the kernel of A.',
      provider: 'openai',
      account: 'oai-1',
      model: 'gpt-5',
      grounding: {
        kind: 'grounded',
        sources: [
          { sourceId: SOURCE_ID, name: 'Chapter 3.pdf', page: 4 },
          { sourceId: SOURCE_ID, name: 'Chapter 3.pdf', page: 5 },
        ],
      },
    }),
  ]
}

async function sendAndOpenUnavailable(text: string): Promise<HTMLElement> {
  await openProjectChat()
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: text } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  return screen.findByRole('region', { name: 'Grounding unavailable' })
}

function expectGeneralHelpPosts(posts: { method: string; path: string; body: unknown }[]): void {
  const chatPosts = posts.filter((p) => p.path === '/chat')
  expect(chatPosts).toHaveLength(2)
  expect(chatPosts[1]?.body).toEqual({
    chatId: CHAT_ID,
    text: 'Explain basis without my PDF',
    grounding: 'general-help',
  })
  expect(posts.some((p) => p.path === '/auth/selection')).toBe(false)
}

describe('Grounded chat general help and citations', () => {
  beforeEach(() => {
    setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
  })

  it('returns the prompt to the composer and sends it without sources', async () => {
    const { posts } = installGroundedSidecar({
      selection: SELECTION_ANTHROPIC,
      accounts: [ANTHROPIC, OPENAI_OAUTH, KIMI],
      chatFrames: generalHelpFrames(),
    })

    const panel = await sendAndOpenUnavailable('Explain basis without my PDF')
    expect(within(panel).getByText(/learner@openai\.example/u)).toBeTruthy()
    expect(within(panel).getByText(/Kimi API key/iu)).toBeTruthy()
    expect(within(panel).queryByRole('button', { name: /switch/iu })).toBeNull()
    expect(posts.some((p) => p.path === '/auth/selection')).toBe(false)

    fireEvent.click(within(panel).getByRole('button', { name: 'Edit without sources' }))
    const box = screen.getByLabelText<HTMLTextAreaElement>('Message')
    await waitFor(() => expect(box.value).toBe('Explain basis without my PDF'))
    expect(posts.filter((p) => p.path === '/chat')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => {
      expect(screen.getByText(/Generally, a basis spans and is independent/u)).toBeTruthy()
    })

    expectGeneralHelpPosts(posts)
  })

  it('renders grounded citations and general-help label on done without a prior gate', async () => {
    installGroundedSidecar({
      selection: SELECTION_OPENAI,
      chatFrames: citationFrames(),
    })

    await openProjectChat()
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Null space?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => {
      expect(screen.getByText(/The null space is the kernel of A/u)).toBeTruthy()
    })
    const grounded = screen.getByLabelText('Grounded sources')
    expect(within(grounded).getByText('Chapter 3.pdf · p. 4')).toBeTruthy()
    expect(within(grounded).getByText('Chapter 3.pdf · p. 5')).toBeTruthy()
  })
})
