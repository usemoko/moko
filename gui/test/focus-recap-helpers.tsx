import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { vi } from 'vite-plus/test'

import { ShellSlotsProvider } from '../src/components/shell-slots'
import { WorkspaceProvider } from '../src/lib/workspace'

const CHAT_A = '550e8400-e29b-41d4-a716-446655440000'
const CHAT_B = '550e8400-e29b-41d4-a716-446655440001'
const ATTEMPT_ID = '660e8400-e29b-41d4-a716-446655440010'
const GENERATED_AT = 1_700_000_100_000
const ACTIVITY_AT = 1_700_000_000_000

const WIRE_NULL = null

interface FocusPayload {
  chatId: string
  activity: { kind: string; text: string; createdAt: number }
  claims: { text: string; attemptIds: string[]; uncertain?: boolean }[]
  nextStep: { kind: string; text: string } | null
  returnOffers?: { tag: string; attemptIds: string[] }[]
  generatedAt: number | null
}

function jsonResponse(data: unknown, status = 200): Response {
  return Response.json(data, { status })
}

function sseResponse(frames: { event: string; data: unknown }[]): Response {
  const body = frames
    .map((frame) => `event: ${frame.event}\ndata: ${JSON.stringify(frame.data)}\n\n`)
    .join('')
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  })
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

function baseRecap(chatId: string, overrides: Partial<FocusPayload> = {}): FocusPayload {
  return {
    chatId,
    activity: {
      kind: 'explanation',
      text: 'Read an explanation of derivatives.',
      createdAt: ACTIVITY_AT,
    },
    claims: [
      {
        text: 'You differentiated a polynomial independently.',
        attemptIds: [ATTEMPT_ID],
      },
    ],
    nextStep: {
      kind: 'fresh-problem',
      text: 'Try a fresh product-rule problem.',
    },
    generatedAt: GENERATED_AT,
    ...overrides,
  }
}

const FOCUS_GET = /^\/chats\/(?<chatId>[^/]+)\/focus$/u
const FOCUS_REFRESH = /^\/chats\/(?<chatId>[^/]+)\/focus\/refresh$/u

function defaultRefreshResponse(): Response {
  return sseResponse([
    {
      event: 'done',
      data: {
        text: '',
        provider: 'anthropic',
        account: 'acct-1',
        model: 'claude-sonnet-4-5',
      },
    },
  ])
}

function resolveRefresh(
  path: string,
  method: string,
  refresh: ((chatId: string) => Response) | undefined,
): Response | undefined {
  const match = FOCUS_REFRESH.exec(path)
  if (!match?.groups?.chatId || method !== 'POST') {
    return
  }
  return refresh ? refresh(match.groups.chatId) : defaultRefreshResponse()
}

function resolveGet(
  path: string,
  method: string,
  byChat: Map<string, FocusPayload>,
): Response | undefined {
  const match = FOCUS_GET.exec(path)
  if (!match?.groups?.chatId || method !== 'GET') {
    return
  }
  const focus = byChat.get(match.groups.chatId)
  if (!focus) {
    return jsonResponse({ error: `unknown chat: ${match.groups.chatId}` }, 404)
  }
  return jsonResponse({ focus })
}

function resolveFocusResponse(input: {
  path: string
  method: string
  byChat: Map<string, FocusPayload>
  refresh?: (chatId: string) => Response
}): Response {
  const { path, method, byChat, refresh } = input
  return (
    resolveRefresh(path, method, refresh) ??
    resolveGet(path, method, byChat) ??
    jsonResponse({ error: `unhandled ${method} ${path}` }, 500)
  )
}

function installFocusFetch(options: {
  byChat: Map<string, FocusPayload>
  refresh?: (chatId: string) => Response
}) {
  const calls: { method: string; path: string }[] = []
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const path = pathOf(input)
    const method = methodOf(input, init)
    calls.push({ method, path })
    return resolveFocusResponse({
      path,
      method,
      byChat: options.byChat,
      refresh: options.refresh,
    })
  })
  vi.stubGlobal('fetch', fetchMock)
  return { calls, fetchMock }
}

export type { FocusPayload }
function renderWithPanel(ui: ReactElement) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  })
  const host = document.createElement('div')
  document.body.append(host)
  return render(
    <WorkspaceProvider>
      <ShellSlotsProvider elements={{ panel: host }}>{ui}</ShellSlotsProvider>
    </WorkspaceProvider>,
  )
}

function expandClaim(index = 0): void {
  fireEvent.click(screen.getAllByRole('button', { name: /^\d+ attempts?$/u })[index]!)
}

export {
  expandClaim,
  renderWithPanel,
  ACTIVITY_AT,
  ATTEMPT_ID,
  baseRecap,
  CHAT_A,
  CHAT_B,
  GENERATED_AT,
  installFocusFetch,
  jsonResponse,
  sseResponse,
  WIRE_NULL,
}
