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

describe('a model confirms the match', () => {
  it('creates a new Project when the model says none of the closest fits', async () => {
    const { app, learning } = await harness('kimi')
    const prep = learning.createProject({
      title: 'Coding Interview Preparation',
      goal: 'Build the algorithm skills needed for coding interviews',
      path: [],
      nextStep: null,
    })
    learning.addProjectMatchTerms(prep.id, ['coding patterns', 'javascript', 'programming'])
    const chat = learning.createChat()
    const requests = mockSequence([
      toolReply('file_chat', {
        title: 'Learn Strudel',
        goal: 'Make music by live coding patterns in Strudel',
        keywords: ['strudel', 'live coding', 'music', 'patterns', 'javascript', 'programming'],
      }),
      kimiChatReply('Strudel patterns are strings of sounds.'),
      toolReply('pick_project', { project: null }),
    ])

    const events = await collect(app, chat.id, 'i want to learn strudel, i want to make music')
    const filed = JSON.parse(events.find((event) => event.event === 'filed')!.data) as Record<
      string,
      unknown
    >
    expect(filed).toMatchObject({ createdProject: true, projectTitle: 'Learn Strudel' })
    expect(filed.projectId).not.toBe(prep.id)
    const picker = JSON.stringify(requests[2])
    expect(picker).toContain('Coding Interview Preparation')
    expect(picker).toContain('Make music by live coding patterns in Strudel')
    expect(picker).not.toContain(prep.id)
    expect(JSON.stringify(requests.slice(0, 2))).not.toContain('Coding Interview Preparation')
  })

  it('moves the chat to the Project the model picks', async () => {
    const { app, learning } = await harness('kimi')
    learning.createProject({
      title: 'Garden Notes',
      goal: 'Grow orchids',
      path: [],
      nextStep: null,
    })
    const prep = learning.createProject({
      title: 'Coding Interview Preparation',
      goal: 'Build the algorithm skills needed for coding interviews',
      path: [],
      nextStep: null,
    })
    const chat = learning.createChat()
    const requests = mockSequence([
      toolReply('file_chat', {
        title: 'Two sum',
        goal: 'Solve two sum with a hash map for interviews',
        keywords: ['hash maps', 'coding interviews', 'algorithms'],
      }),
      kimiChatReply('Store each number as you go.'),
      toolReply('pick_project', { project: 1 }),
    ])

    const events = await collect(app, chat.id, 'how do I do two sum in O(n)?')
    const filed = JSON.parse(events.find((event) => event.event === 'filed')!.data) as Record<
      string,
      unknown
    >
    expect(filed).toMatchObject({ projectId: prep.id, createdProject: false })
    expect(JSON.stringify(requests[2])).not.toContain('Garden Notes')
  })
})
