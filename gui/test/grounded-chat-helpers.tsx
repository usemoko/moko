import { fireEvent, render, screen, within } from '@testing-library/react'
import { vi } from 'vite-plus/test'

import { refreshAgentAuth } from '../src/lib/agent-auth'
import { Chat } from '../src/routes/chat'
import {
  authModelsResponse,
  authProvidersResponse,
  authStatusResponse,
  CHAT_ID,
  chatDetailResponse,
  chatsListResponse,
  CREATED_AT,
  emptyResponse,
  jsonResponse,
  ANTHROPIC,
  KIMI,
  OPENAI_OAUTH,
  PROJECT_ID,
  projectsListResponse,
  SELECTION_OPENAI,
  sseFrame,
  sseResponse,
  WIRE_NULL,
} from './grounded-chat-fixtures'
import type { Account, ChatMessage, Selection } from './grounded-chat-fixtures'

/**
 * Shared grounded Project chat fetch install (#97).
 */

/**
 * @param {RequestInfo | URL} input - Fetch target.
 * @returns {string} Pathname under the sidecar origin.
 */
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

function decodeBodyInit(rawBody: BodyInit): string {
  if (typeof rawBody === 'string') {
    return rawBody
  }
  if (rawBody instanceof ArrayBuffer) {
    return new TextDecoder().decode(rawBody)
  }
  if (ArrayBuffer.isView(rawBody)) {
    return new TextDecoder().decode(rawBody)
  }
  return String(rawBody)
}

function bodyOf(_input: RequestInfo | URL, init?: RequestInit): unknown {
  const rawBody: BodyInit | undefined = init?.body
  if (rawBody === undefined || rawBody === '') {
    return undefined
  }
  return JSON.parse(decodeBodyInit(rawBody)) as unknown
}

type AssistantGrounding = NonNullable<Extract<ChatMessage, { role: 'assistant' }>['grounding']>

function donePayloadFromFrame(frame: string):
  | {
      text: string
      provider: string
      account: string
      model: string
      grounding?: AssistantGrounding
    }
  | undefined {
  const lines = frame.split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i] === 'event: done' && lines[i + 1]?.startsWith('data: ')) {
      return JSON.parse(lines[i + 1]!.slice(6)) as {
        text: string
        provider: string
        account: string
        model: string
        grounding?: AssistantGrounding
      }
    }
  }
  return undefined
}

interface InstallOptions {
  accounts?: Account[]
  selection?: Selection
  chatFrames?: string[]
}

interface SidecarState {
  accounts: Account[]
  selection: Selection
  chatFrames: string[]
  posts: { method: string; path: string; body: unknown }[]
  chatPostCount: number
  messages: ChatMessage[]
}

interface RouteArgs {
  state: SidecarState
  path: string
  method: string
  parsed: unknown
}

function handleChatPost(state: SidecarState, parsed: unknown): Response {
  state.posts.push({ method: 'POST', path: '/chat', body: parsed })
  const frame =
    state.chatFrames[state.chatPostCount] ??
    sseFrame('done', {
      text: 'default reply',
      provider: state.selection.provider,
      account: state.selection.account,
      model: state.selection.model,
    })
  state.chatPostCount += 1

  if (
    parsed &&
    typeof parsed === 'object' &&
    'text' in parsed &&
    typeof parsed.text === 'string' &&
    frame.includes('event: done')
  ) {
    const done = donePayloadFromFrame(frame)
    if (done) {
      // Mirror backend: GET history after done includes the same grounding.
      state.messages.push(
        { role: 'user', text: parsed.text, createdAt: CREATED_AT + state.chatPostCount },
        {
          role: 'assistant',
          text: done.text,
          createdAt: CREATED_AT + state.chatPostCount + 1,
          provider: done.provider,
          account: done.account,
          model: done.model,
          ...(done.grounding === undefined ? {} : { grounding: done.grounding }),
        },
      )
    }
  }
  return sseResponse(frame)
}

function routeAuth(args: RouteArgs): Response | undefined {
  if (args.path === '/auth/status' && args.method === 'GET') {
    return authStatusResponse(args.state.accounts, args.state.selection)
  }
  if (args.path === '/auth/providers' && args.method === 'GET') {
    return authProvidersResponse()
  }
  if (args.path === '/auth/models' && args.method === 'GET') {
    return authModelsResponse()
  }
  if (args.path === '/auth/selection' && args.method === 'POST') {
    args.state.posts.push({ method: args.method, path: args.path, body: args.parsed })
    return emptyResponse(204)
  }
  return undefined
}

function routeCatalog(state: SidecarState, path: string, method: string): Response | undefined {
  if (path === '/projects' && method === 'GET') {
    return projectsListResponse()
  }
  if (path === '/chats' && method === 'GET') {
    return chatsListResponse()
  }
  if (path === `/chats/${CHAT_ID}` && method === 'GET') {
    return chatDetailResponse(state.messages)
  }
  if (method === 'GET' && path === `/chats/${CHAT_ID}/practice`) {
    return jsonResponse({ problem: WIRE_NULL })
  }
  return undefined
}

function routeTurn(args: RouteArgs): Response | undefined {
  if (args.path === '/chat' && args.method === 'POST') {
    return handleChatPost(args.state, args.parsed)
  }
  if (args.method === 'POST' && args.path === `/projects/${PROJECT_ID}/grounding-confirmations`) {
    args.state.posts.push({ method: args.method, path: args.path, body: args.parsed })
    return emptyResponse(204)
  }
  return undefined
}

function routeGrounded(args: RouteArgs): Response | undefined {
  return routeAuth(args) ?? routeCatalog(args.state, args.path, args.method) ?? routeTurn(args)
}

function installGroundedSidecar(options: InstallOptions = {}) {
  const state: SidecarState = {
    accounts: options.accounts ?? [OPENAI_OAUTH, ANTHROPIC, KIMI],
    selection: options.selection ?? SELECTION_OPENAI,
    chatFrames: [...(options.chatFrames ?? [])],
    posts: [],
    chatPostCount: 0,
    messages: [],
  }

  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const path = pathOf(input)
    const method = methodOf(input, init)
    const parsed = bodyOf(input, init)
    const handled = routeGrounded({ state, path, method, parsed })
    if (handled) {
      return handled
    }
    return jsonResponse({ error: `unhandled ${method} ${path}` }, 500)
  })

  vi.stubGlobal('fetch', fetchMock)
  return { posts: state.posts, fetchMock }
}

async function openProjectChat(): Promise<void> {
  await refreshAgentAuth()
  render(<Chat />)
  const sidebar = await screen.findByRole('complementary', { name: 'Chats' })
  fireEvent.click(within(sidebar).getByRole('button', { name: 'Linear algebra' }))
  await screen.findByRole('group', { name: 'Conversation' })
}

export { installGroundedSidecar, openProjectChat }
export {
  ANTHROPIC,
  CHAT_ID,
  KIMI,
  OPENAI_OAUTH,
  PROJECT_ID,
  SELECTION_ANTHROPIC,
  SELECTION_OPENAI,
  SOURCE_ID,
  sseFrame,
} from './grounded-chat-fixtures'
