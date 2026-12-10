import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import { sseResponse } from './chat/helpers'
import { harness } from './grounded-turns-harness'
import { CHAT_COMPLETIONS_URL, kimiChatReply } from './kimi/helpers'
import { expectSseOk, readSse } from './sse'
import type { SseEvent } from './sse'

afterEach(() => {
  vi.unstubAllGlobals()
})

function toolReply(name: string, input: Record<string, unknown>): string {
  const chunk = (choice: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    `data: ${JSON.stringify({
      id: 'chatcmpl-test',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'k3',
      choices: [{ index: 0, ...choice }],
      ...extra,
    })}\n\n`
  return [
    chunk({
      delta: {
        role: 'assistant',
        content: '',
        tool_calls: [
          {
            index: 0,
            id: 'call_file',
            type: 'function',
            function: { name, arguments: JSON.stringify(input) },
          },
        ],
      },
    }),
    chunk(
      { delta: {}, finish_reason: 'tool_calls' },
      { usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 } },
    ),
    'data: [DONE]\n\n',
  ].join('')
}

function mockSequence(replies: string[]): Record<string, unknown>[] {
  const chats: Record<string, unknown>[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url !== CHAT_COMPLETIONS_URL) throw new Error(`unexpected fetch: ${url}`)
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      if (JSON.stringify(body.tools ?? []).includes('propose_teaching_policy')) {
        return sseResponse(kimiChatReply('{}'))
      }
      chats.push(body)
      return sseResponse(replies[Math.min(chats.length - 1, replies.length - 1)]!)
    }),
  )
  return chats
}

async function collect(app: AgentApp, chatId: string, text: string): Promise<SseEvent[]> {
  const response = await app.request('http://127.0.0.1/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chatId, text }),
  })
  expectSseOk(response)
  const events: SseEvent[] = []
  for await (const event of readSse(response.body as ReadableStream<Uint8Array>)) {
    events.push(event)
    if (event.event === 'done' || event.event === 'error') break
  }
  return events
}

describe('agent filing during a turn', () => {
  it('files the chat, keeps answering, and announces it before done', async () => {
    const { app, learning } = await harness('kimi')
    const project = learning.createProject({
      title: 'Rust ownership',
      goal: 'Understand borrowing and lifetimes in Rust',
      path: [],
      nextStep: null,
    })
    const garden = learning.createProject({
      title: 'Garden Notes',
      goal: 'Grow orchids',
      path: [],
      nextStep: null,
    })
    const chat = learning.createChat()
    const chats = mockSequence([
      toolReply('file_chat', { title: 'Rust borrowing', goal: 'Understand lifetimes' }),
      kimiChatReply('A borrow lends access without moving ownership.'),
    ])

    const events = await collect(app, chat.id, 'How do lifetimes relate to borrowing in Rust?')
    const names = events.map((event) => event.event)
    expect(names.slice(-2)).toEqual(['filed', 'done'])
    const filed = JSON.parse(events.at(-2)!.data) as Record<string, unknown>
    expect(filed).toMatchObject({
      chatId: chat.id,
      projectId: project.id,
      previousProjectId: null,
      createdProject: false,
    })
    expect(JSON.parse(events.at(-1)!.data)).toMatchObject({
      text: 'A borrow lends access without moving ownership.',
    })
    expect(learning.listChats().find((c) => c.id === chat.id)?.projectId).toBe(project.id)
    const outbound = JSON.stringify(chats)
    expect(outbound).not.toContain('Garden Notes')
    expect(outbound).not.toContain(garden.id)
    expect(outbound).not.toContain(project.id)
  })
})
