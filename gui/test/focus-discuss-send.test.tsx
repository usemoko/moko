import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { getAgentAuthState, refreshAgentAuth } from '../src/lib/agent-auth'
import { setAgentAuthState } from '../src/lib/agent-auth/state'
import { Chat } from '../src/routes/chat'
import {
  ATTEMPT_ID,
  baseRecap,
  CHAT_A,
  CHAT_B,
  jsonResponse,
  sseResponse,
  WIRE_NULL,
} from './focus-recap-helpers'

/**
 * Chat Discuss in chat (#91): attach without auto-send; carry reference on
 * manual Send only.
 */

const ACCOUNT = {
  provider: 'anthropic',
  type: 'oauth' as const,
  key: 'acct-1',
  email: 'learner@example.com',
  groundingEligible: true,
}

const SELECTION = {
  provider: 'anthropic',
  account: 'acct-1',
  model: 'claude-sonnet-4-5',
}

const CREATED_AT = 1_700_000_000_000
const PROJECT = {
  id: '660e8400-e29b-41d4-a716-446655440020',
  title: 'Calculus',
  goal: 'Differentiate polynomials',
  path: [],
  nextStep: WIRE_NULL,
  createdAt: CREATED_AT,
  goalHistory: [],
}
const CLAIM = 'You differentiated a polynomial independently.'
const SOURCE_GATE = {
  event: 'confirmation-required',
  data: {
    projectId: PROJECT.id,
    provider: SELECTION.provider,
    account: SELECTION.account,
    dataKind: 'source-excerpts',
    recipient: 'Claude (learner@example.com)',
    trainingNote: 'Account settings govern training and retention.',
  },
}
const REUSE_GATE = {
  event: 'confirmation-required',
  data: {
    ...SOURCE_GATE.data,
    dataKind: 'reused-attempts',
    originProjects: ['Algebra', 'Geometry'],
  },
}
const DONE = { event: 'done', data: { ...SELECTION, text: 'Noted.' } }
const PRACTICE = {
  id: '660e8400-e29b-41d4-a716-446655440030',
  statement: 'Differentiate x squared.',
}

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

function installSidecar({
  project = false,
  chatReplies = [[DONE]],
  refreshFrames = [DONE],
  waitForConfirmation,
}: {
  project?: boolean
  chatReplies?: Parameters<typeof sseResponse>[0][]
  refreshFrames?: Parameters<typeof sseResponse>[0]
  waitForConfirmation?: Promise<void>
} = {}) {
  const chatPosts: unknown[] = []
  const confirmationPosts: unknown[] = []
  const focusRefreshPaths: string[] = []
  const recap = baseRecap(CHAT_A)
  const chat = {
    id: CHAT_A,
    title: 'Derivatives',
    createdAt: CREATED_AT,
    ...(project ? { projectId: PROJECT.id } : {}),
  }
  const otherChat = { id: CHAT_B, title: 'Notes', createdAt: CREATED_AT }
  let hasPractice = false
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = pathOf(input)
    const method = methodOf(input, init)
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
      return jsonResponse({ projects: project ? [PROJECT] : [] })
    }
    if (path === '/chats' && method === 'GET') {
      return jsonResponse({ chats: [chat, otherChat] })
    }
    if (path === `/chats/${CHAT_A}` && method === 'GET') {
      return jsonResponse({ chat, messages: [] })
    }
    if (path === `/chats/${CHAT_B}` && method === 'GET') {
      return jsonResponse({ chat: otherChat, messages: [] })
    }
    if (path.endsWith('/practice') && method === 'GET') {
      return jsonResponse({
        problem:
          hasPractice && path === `/chats/${CHAT_A}/practice`
            ? { ...PRACTICE, chatId: CHAT_A, status: 'active', draft: '' }
            : WIRE_NULL,
      })
    }
    if (path === `/chats/${CHAT_A}/focus` && method === 'GET') {
      return jsonResponse({ focus: recap })
    }
    if (path === `/projects/${PROJECT.id}/focus` && method === 'GET') {
      return jsonResponse({
        focus: {
          projectId: PROJECT.id,
          goal: PROJECT.goal,
          activity: recap.activity,
          claims: [
            { text: CLAIM, attemptIds: [ATTEMPT_ID], work: 'independent', role: 'progress' },
          ],
          nextStep: { kind: 'fresh-problem', text: 'Try a fresh derivative problem.' },
          generatedAt: recap.generatedAt,
        },
      })
    }
    if (path.endsWith('/focus/refresh') && method === 'POST') {
      focusRefreshPaths.push(path)
      return sseResponse([refreshFrames[focusRefreshPaths.length - 1] ?? DONE])
    }
    if (path === `/projects/${PROJECT.id}/grounding-confirmations` && method === 'POST') {
      confirmationPosts.push(bodyOf(input, init))
      await waitForConfirmation
      return new Response(undefined, { status: 204 })
    }
    if (path === '/chat' && method === 'POST') {
      chatPosts.push(bodyOf(input, init))
      const frames = chatReplies[chatPosts.length - 1] ?? [DONE]
      hasPractice ||= frames.some((frame) => frame.event === 'practice')
      return sseResponse(frames)
    }
    return jsonResponse({ error: `unhandled ${method} ${path}` }, 500)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { chatPosts, confirmationPosts, focusRefreshPaths }
}

async function openFocus(project: boolean): Promise<HTMLElement> {
  await refreshAgentAuth()
  render(<Chat />)

  const sidebar = await screen.findByRole('complementary', { name: 'Chats' })
  if (project) {
    fireEvent.click(await within(sidebar).findByRole('button', { name: 'Actions for Calculus' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Focus' }))
  } else {
    fireEvent.click(await within(sidebar).findByRole('button', { name: 'Derivatives' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Practice' }))
  }
  const recap = await screen.findByTestId(project ? 'project-focus-recap' : 'focus-recap')
  await within(recap).findByText(CLAIM)
  return recap
}

async function discuss(recap: HTMLElement): Promise<void> {
  fireEvent.click(within(recap).getByRole('button', { name: 'Discuss in chat' }))
  await screen.findByTestId('discuss-attachment')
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
    const { chatPosts } = installSidecar()

    await discuss(await openFocus(false))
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
        claimText: CLAIM,
        attemptIds: [ATTEMPT_ID],
      },
    })
  })

  it('retries the original Project discussion after reuse consent', async () => {
    const { chatPosts, confirmationPosts } = installSidecar({
      project: true,
      chatReplies: [[REUSE_GATE], [DONE]],
    })
    await discuss(await openFocus(true))
    expect(chatPosts).toHaveLength(0)

    fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), {
      target: { value: 'I challenge this Project claim.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    const reuse = await screen.findByRole('region', { name: 'Reuse confirmation' })
    expect(within(reuse).getByText(/submitted attempts from Algebra.*Geometry/u)).toBeTruthy()
    fireEvent.click(within(reuse).getByRole('button', { name: 'Confirm and send' }))
    await waitFor(() => expect(chatPosts).toHaveLength(2))

    expect(confirmationPosts).toEqual([
      { provider: SELECTION.provider, account: SELECTION.account, dataKind: 'reused-attempts' },
    ])
    const expectedRequest = {
      chatId: CHAT_A,
      text: 'I challenge this Project claim.',
      discussion: { scope: 'project-focus', claimText: CLAIM, attemptIds: [ATTEMPT_ID] },
    }
    expect(chatPosts).toEqual([expectedRequest, expectedRequest])
  })

  it('continues a gated Project Focus refresh without sending a chat turn', async () => {
    const { chatPosts, confirmationPosts, focusRefreshPaths } = installSidecar({
      project: true,
      refreshFrames: [REUSE_GATE, DONE],
    })
    const recap = await openFocus(true)
    fireEvent.click(within(recap).getByRole('button', { name: 'Refresh' }))
    const reuse = await screen.findByRole('region', { name: 'Reuse confirmation' })
    const refreshPath = `/projects/${PROJECT.id}/focus/refresh`
    expect(focusRefreshPaths).toEqual([refreshPath])
    expect(chatPosts).toHaveLength(0)
    expect(confirmationPosts).toHaveLength(0)
    expect(screen.queryByTestId('project-focus-recap')).toBeNull()

    fireEvent.click(within(reuse).getByRole('button', { name: 'Confirm and refresh Focus' }))
    await screen.findByTestId('project-focus-recap')
    expect(focusRefreshPaths).toEqual([refreshPath, refreshPath])
    expect(confirmationPosts).toEqual([
      { provider: SELECTION.provider, account: SELECTION.account, dataKind: 'reused-attempts' },
    ])
    expect(chatPosts).toHaveLength(0)
  })

  it.each(['Confirm and send', 'Continue with general help'])(
    'keeps the Project practice request when choosing %s',
    async (choice) => {
      const { chatPosts, confirmationPosts } = installSidecar({
        project: true,
        chatReplies: [[REUSE_GATE], [{ event: 'practice', data: PRACTICE }, DONE]],
      })
      await openFocus(true)
      const start = screen.getByRole('button', { name: 'Start a problem' })
      await waitFor(() => expect(start).toHaveProperty('disabled', false))
      fireEvent.click(start)
      const reuse = await screen.findByRole('region', { name: 'Reuse confirmation' })
      expect(screen.queryByTestId('project-focus-recap')).toBeNull()

      fireEvent.click(within(reuse).getByRole('button', { name: choice }))
      await screen.findByTestId('project-focus-recap')
      expect(await screen.findByText(PRACTICE.statement)).toBeTruthy()
      const request = { chatId: CHAT_A, action: 'practice' }
      expect(chatPosts).toEqual([
        request,
        choice === 'Confirm and send' ? request : { ...request, grounding: 'general-help' },
      ])
      expect(confirmationPosts).toHaveLength(choice === 'Confirm and send' ? 1 : 0)
    },
  )

  it.each(['chat', 'model'])(
    'does not replay a gated turn after the %s changes',
    async (change) => {
      const { promise, resolve } = Promise.withResolvers<void>()
      const { chatPosts, confirmationPosts } = installSidecar({
        project: true,
        chatReplies: [[REUSE_GATE]],
        waitForConfirmation: promise,
      })
      await discuss(await openFocus(true))
      fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), {
        target: { value: 'I challenge this Project claim.' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      const reuse = await screen.findByRole('region', { name: 'Reuse confirmation' })
      fireEvent.click(within(reuse).getByRole('button', { name: 'Confirm and send' }))
      await waitFor(() => expect(confirmationPosts).toHaveLength(1))

      if (change === 'chat') {
        const sidebar = screen.getByRole('complementary', { name: 'Chats' })
        fireEvent.click(within(sidebar).getByRole('button', { name: 'Notes' }))
        await screen.findByRole('button', { name: 'Practice' })
      } else {
        act(() => {
          setAgentAuthState({
            ...getAgentAuthState(),
            selection: { ...SELECTION, model: 'claude-opus-4-5' },
          })
        })
      }
      await act(async () => {
        resolve()
        await promise
      })
      expect(chatPosts).toHaveLength(1)
    },
  )
})
