import { RouterProvider, createMemoryHistory } from '@tanstack/react-router'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Profiler } from 'react'

import { refreshAgentAuth } from '../../gui/src/lib/agent-auth'
import { createAppRouter } from '../../gui/src/router'
import { loadMathSupport } from '../../platform/ui/src/components/markdown'
import { loadHighlighter } from '../../platform/ui/src/lib/highlighter'
import { ATTRIBUTION, CHAT_ID, CREATED_AT } from './fixture'
import type { BenchMessage } from './fixture'
import { probe, recordCommit, recordRequest, streamTap, watchCodeBlockMounts } from './seams'

const ACCOUNT = {
  provider: ATTRIBUTION.provider,
  type: 'oauth',
  key: ATTRIBUTION.account,
  email: 'learner@example.test',
}
const SELECTION = {
  provider: ATTRIBUTION.provider,
  account: ATTRIBUTION.account,
  model: ATTRIBUTION.model,
}
const CHAT = { id: CHAT_ID, title: 'Selection sort', createdAt: CREATED_AT }
const HIGHLIGHTED_LANGUAGES = ['python', 'typescript']

const sidecar = { messages: [] as BenchMessage[], unhandled: [] as string[], sent: '' }

function json(data: unknown): Response {
  return Response.json(data)
}

function rawJson(body: string): Response {
  return new Response(body, { headers: { 'content-type': 'application/json' } })
}

const ROUTES = new Map<string, () => Response>([
  ['GET /auth/status', () => json({ accounts: [ACCOUNT], reLogin: [], selection: SELECTION })],
  ['GET /auth/providers', () => json({ providers: [] })],
  [
    'GET /auth/models',
    () =>
      json({
        providers: [
          { provider: ATTRIBUTION.provider, models: [{ id: ATTRIBUTION.model, name: 'Bench' }] },
        ],
      }),
  ],
  ['GET /projects', () => json({ projects: [] })],
  ['GET /chats', () => json({ chats: [CHAT] })],
  [`GET /chats/${CHAT_ID}`, () => json({ chat: CHAT, messages: sidecar.messages })],
  [`GET /chats/${CHAT_ID}/practice`, () => rawJson('{"problem":null}')],
  [`GET /chats/${CHAT_ID}/prediction-check`, () => rawJson('{"check":null,"setupComplete":true}')],
])

function installSidecar(): void {
  globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
    const key = `${method} ${url.pathname}`
    recordRequest(key)
    const route = ROUTES.get(key)
    if (route === undefined) {
      sidecar.unhandled.push(key)
      return Promise.resolve(Response.json({ error: `bench: unhandled ${key}` }, { status: 404 }))
    }
    return Promise.resolve(route())
  }
}

function ignore(): void {}

function ensureMatchMedia(): void {
  if (typeof globalThis.matchMedia === 'function') {
    return
  }
  Object.defineProperty(globalThis, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      addEventListener: ignore,
      removeEventListener: ignore,
      addListener: ignore,
      removeListener: ignore,
      dispatchEvent: () => false,
    }),
  })
}

async function inAct(work: () => void): Promise<void> {
  await act(async () => {
    work()
    await Promise.resolve()
  })
}

async function settle(): Promise<void> {
  let before = -1
  while (before !== probe.counters.commits) {
    before = probe.counters.commits
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 25)
      })
    })
  }
}

async function waitForOpenChat(): Promise<void> {
  await waitFor(
    () => {
      const conversation = screen.getByRole('group', { name: 'Conversation' })
      if (conversation.querySelectorAll('[data-slot="message"]').length === 0) {
        throw new Error('history has not rendered')
      }
      const box = screen.getByRole('textbox', { name: 'Message' })
      if (box instanceof HTMLTextAreaElement && box.disabled) {
        throw new Error('composer is disabled')
      }
    },
    { timeout: 30_000 },
  )
}

async function mountChat(history: BenchMessage[]): Promise<{ unhandled: string[] }> {
  sidecar.messages = [...history]
  probe.historyTexts = new Set(history.map((message) => message.text))
  ensureMatchMedia()
  installSidecar()
  await Promise.all([
    ...HIGHLIGHTED_LANGUAGES.map((language) => loadHighlighter(language)),
    loadMathSupport(),
  ])
  await refreshAgentAuth()
  watchCodeBlockMounts(document.body)
  const router = createAppRouter(createMemoryHistory({ initialEntries: [`/chat/${CHAT_ID}`] }))
  render(
    <Profiler id="app" onRender={(_id, _phase, actualDuration) => recordCommit(actualDuration)}>
      <RouterProvider router={router} />
    </Profiler>,
  )
  await waitForOpenChat()
  await settle()
  return sidecar
}

async function sendMessage(text: string): Promise<void> {
  sidecar.sent = text
  await inAct(() => {
    fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), { target: { value: text } })
  })
  await inAct(() => {
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  })
  await waitFor(() => {
    if (streamTap.handlers === undefined) {
      throw new Error('turn has not started')
    }
  })
}

function openTurn() {
  const { handlers } = streamTap
  if (handlers === undefined) {
    throw new Error('bench: no open turn; sendMessage must run first')
  }
  return handlers
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve())
  })
}

async function deliverDelta(delta: string): Promise<void> {
  const handlers = openTurn()
  await act(async () => {
    handlers.onDelta(delta)
    await nextFrame()
  })
}

async function finishReply(reply: string): Promise<void> {
  const handlers = openTurn()
  sidecar.messages.push(
    { role: 'user', text: sidecar.sent, createdAt: CREATED_AT + 1_000_000 },
    { role: 'assistant', text: reply, createdAt: CREATED_AT + 1_001_000, ...ATTRIBUTION },
  )
  await inAct(() => handlers.onDone(reply, SELECTION))
  streamTap.handlers = undefined
  await settle()
}

export { deliverDelta, finishReply, mountChat, sendMessage }
