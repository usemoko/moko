import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { lastUserText } from './chat/helpers'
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

function systemPrompt(request: Record<string, unknown> | undefined): string {
  const messages = Array.isArray(request?.messages) ? request.messages : []
  const system = messages.find(
    (message): message is { role: string; content: unknown } =>
      typeof message === 'object' && message !== null && 'role' in message,
  )
  return [system?.role === 'system' ? String(system.content) : '', lastUserText(request)].join(
    '\n\n',
  )
}

describe('a Project created by filing', () => {
  it('starts with an empty path and plans from the conversation without an interview', async () => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    const requests = mockSequence([
      toolReply('file_chat', {
        title: 'Learn Strudel',
        goal: 'Make music by live coding patterns in Strudel',
        keywords: ['strudel', 'live coding', 'music'],
      }),
      kimiChatReply('Strudel patterns are strings of sounds.'),
      kimiChatReply('Try stacking two patterns.'),
    ])

    const events = await collect(app, chat.id, 'i want to learn strudel, i want to make music')
    const filed = JSON.parse(events.find((event) => event.event === 'filed')!.data) as {
      projectId: string
      createdProject: boolean
    }
    expect(filed.createdProject).toBe(true)
    const listed = (await (await app.request('http://127.0.0.1/projects')).json()) as {
      projects: Record<string, unknown>[]
    }
    const project = listed.projects.find((p) => p.id === filed.projectId)
    expect(project).toMatchObject({ path: [], nextStep: null })
    expect(project).not.toHaveProperty('graph')
    expect(project).not.toHaveProperty('pathProposal')

    await collect(app, chat.id, 'how do I play two sounds at once?')
    const next = systemPrompt(requests[2])
    expect(next).toContain('propose_path_update')
    expect(next).toContain('filed')
    expect(next).not.toContain('Wait for their answer')
    expect(next).not.toContain('not quiz questions')
  })

  it('keeps the where-you-stand opening for a Project the learner made', async () => {
    const { app, learning } = await harness('kimi')
    const project = learning.createProject({
      title: 'Learn Strudel',
      goal: 'Make music by live coding patterns in Strudel',
      path: [],
      nextStep: null,
    })
    const chat = learning.createChat(project.id)
    const requests = mockSequence([kimiChatReply('What have you made so far?')])

    await collect(app, chat.id, 'how do I play two sounds at once?')
    expect(systemPrompt(requests[0])).toContain('Wait for their answer')
  })
})

describe('filing against a graph Project', () => {
  it('shows the match call only the milestone outcomes', async () => {
    const { app, learning } = await harness('kimi')
    const spark = learning.createProject({
      title: 'PySpark pipelines',
      goal: 'Move into data engineering with PySpark',
      path: [],
      nextStep: null,
    })
    const source = { url: 'https://spark.apache.org/docs/latest/', title: 'Spark docs' }
    const proposal = learning.proposePath(spark.id, {
      graph: {
        milestones: [
          {
            id: 'frames',
            outcome: 'Reshape a DataFrame without collecting it',
            conceptTags: ['lazy-evaluation-tag'],
            sources: [source],
            requires: [],
            steps: [
              { kind: 'practice', text: 'Filter a frame step text', conceptTags: [] },
              { kind: 'read', text: 'Read about narrow transformations', conceptTags: [] },
            ],
          },
          {
            id: 'joins',
            outcome: 'Join two large tables in PySpark',
            conceptTags: ['broadcast-join-tag'],
            sources: [],
            requires: ['frames'],
          },
          {
            id: 'pipeline',
            outcome: 'Ship a nightly PySpark pipeline',
            conceptTags: ['scheduling-tag'],
            sources: [],
            requires: ['joins'],
          },
        ],
        suggestedNext: 'frames',
      },
      reason: 'You write pandas daily.',
    })
    learning.decidePathProposal(spark.id, proposal.id, 'accept')
    const chat = learning.createChat()
    const requests = mockSequence([
      toolReply('file_chat', {
        title: 'Spark joins',
        goal: 'Join large tables in PySpark',
        keywords: ['pyspark', 'joins', 'data engineering'],
      }),
      kimiChatReply('Broadcast the small side.'),
      toolReply('pick_project', { project: 1 }),
    ])

    await collect(app, chat.id, 'how do I join two big tables in pyspark?')
    const picker = JSON.stringify(requests[2])
    expect(picker).toContain('PySpark pipelines')
    expect(picker).toContain('Reshape a DataFrame without collecting it')
    expect(picker).toContain('Join two large tables in PySpark')
    expect(picker).toContain('Ship a nightly PySpark pipeline')
    for (const hidden of [
      '-tag',
      'spark.apache.org',
      'Spark docs',
      'step text',
      'narrow transformations',
      'suggestedNext',
    ]) {
      expect(picker).not.toContain(hidden)
    }
  })
})
