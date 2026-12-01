import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { refreshAgentAuth } from '../src/lib/agent-auth'
import { setAgentAuthState } from '../src/lib/agent-auth/state'
import { Chat } from '../src/routes/chat'
import { ATTEMPT_ID, baseRecap, CHAT_A, jsonResponse, sseResponse } from './focus-recap-helpers'

/**
 * Chat Discuss in chat (#91): attach without auto-send; carry reference on
 * manual Send only.
 */

const ACCOUNT = {
  provider: 'anthropic',
  type: 'oauth' as const,
  key: 'acct-1',
  email: 'learner@example.com',
}

const SELECTION = {
  provider: 'anthropic',
  account: 'acct-1',
  model: 'claude-sonnet-4-5',
}

const CREATED_AT = 1_700_000_000_000

function pathOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return new URL(input, 'http://127.0.0.1:8788').pathname
  }
  if (input instanceof URL) {
    return new URL(input.href, 'http://127.0.0.1:8788').pathname
  }
  return new URL(input.url, 'http://127.0.0.1:8788').pathname
}

function methodOf(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) {
    return init.method.toUpperCase()
  }
  if (typeof input === 'object' && 'method' in input && input.method) {
    return String(input.method).toUpperCase()
  }
  return 'GET'
}

function bodyOf(_input: RequestInfo | URL, init?: RequestInit): unknown {
  const rawBody = init?.body
  if (rawBody === undefined || rawBody === '') {
    return undefined
  }
  const text =
    typeof rawBody === 'string'
      ? rawBody
      : rawBody instanceof ArrayBuffer
        ? new TextDecoder().decode(rawBody)
        : String(rawBody)
  return JSON.parse(text) as unknown
}

describe('Chat Focus discuss attach and send', () => {
  beforeEach(() => {
    setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
  })

  it('does not auto-send on Discuss; POST /chat carries discussion on manual Send', async () => {
    const chatPosts: unknown[] = []
    const recap = baseRecap(CHAT_A)

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = pathOf(input)
      const method = methodOf(input, init)
      const parsed = bodyOf(input, init)

      if (path === '/auth/status' && method === 'GET') {
        return jsonResponse({ accounts: [ACCOUNT], reLogin: [], selection: SELECTION })
      }
      if (path === '/auth/providers' && method === 'GET') {
        return jsonResponse({
          providers: [{ id: 'anthropic', name: 'Claude', authTypes: ['oauth', 'api_key'] }],
        })
      }
      if (path === '/auth/models' && method === 'GET') {
        return jsonResponse({
          providers: [
            {
              provider: 'anthropic',
              models: [{ id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5' }],
            },
          ],
        })
      }
      if (path === '/projects' && method === 'GET') {
        return jsonResponse({ projects: [] })
      }
      if (path === '/chats' && method === 'GET') {
        return jsonResponse({
          chats: [{ id: CHAT_A, title: 'Derivatives', createdAt: CREATED_AT }],
        })
      }
      if (path === `/chats/${CHAT_A}` && method === 'GET') {
        return jsonResponse({
          chat: { id: CHAT_A, title: 'Derivatives', createdAt: CREATED_AT },
          messages: [],
        })
      }
      if (path === `/chats/${CHAT_A}/practice` && method === 'GET') {
        return jsonResponse({ problem: null })
      }
      if (path === `/chats/${CHAT_A}/focus` && method === 'GET') {
        return jsonResponse({ focus: recap })
      }
      if (path === `/chats/${CHAT_A}/focus/refresh` && method === 'POST') {
        return sseResponse([
          {
            event: 'done',
            data: {
              text: '{}',
              provider: SELECTION.provider,
              account: SELECTION.account,
              model: SELECTION.model,
            },
          },
        ])
      }
      if (path === '/chat' && method === 'POST') {
        chatPosts.push(parsed)
        return sseResponse([
          {
            event: 'done',
            data: {
              text: 'Noted.',
              provider: SELECTION.provider,
              account: SELECTION.account,
              model: SELECTION.model,
            },
          },
        ])
      }
      return jsonResponse({ error: `unhandled ${method} ${path}` }, 500)
    })
    vi.stubGlobal('fetch', fetchMock)
    await refreshAgentAuth()

    render(<Chat />)

    const sidebar = await screen.findByRole('complementary', { name: 'Chats' })
    fireEvent.click(within(sidebar).getByRole('button', { name: 'Derivatives' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Practice' })).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Practice' }))

    const recapRoot = await screen.findByTestId('focus-recap')
    await waitFor(() => {
      expect(
        within(recapRoot).getByText(/You differentiated a polynomial independently/u),
      ).toBeTruthy()
    })

    fireEvent.click(within(recapRoot).getByRole('button', { name: 'Discuss in chat' }))

    // Discuss closes Focus and returns to chat with attachment; no /chat POST yet
    expect(await screen.findByTestId('discuss-attachment')).toBeTruthy()
    expect(chatPosts).toHaveLength(0)

    const box = screen.getByRole('textbox', { name: 'Message' })
    fireEvent.change(box, { target: { value: 'I challenge this claim.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => {
      expect(chatPosts.length).toBeGreaterThanOrEqual(1)
    })
    expect(chatPosts[0]).toEqual({
      chatId: CHAT_A,
      text: 'I challenge this claim.',
      discussion: {
        scope: 'focus',
        claimText: 'You differentiated a polynomial independently.',
        attemptIds: [ATTEMPT_ID],
      },
    })
  })
})
