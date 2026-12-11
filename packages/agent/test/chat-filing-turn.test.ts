import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { harness } from './grounded-turns-harness'
import { collect, mockSequence, toolReply } from './kimi-turn-helpers'
import { kimiChatReply } from './kimi/helpers'

afterEach(() => {
  vi.unstubAllGlobals()
})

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
