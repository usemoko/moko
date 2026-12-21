import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { lastUserText } from './chat/helpers'
import { harness } from './grounded-turns-harness'
import { collect, mockSequence, toolReply } from './kimi-turn-helpers'
import { kimiChatReply } from './kimi/helpers'

afterEach(() => {
  vi.unstubAllGlobals()
})

function post(path: string, body: unknown): RequestInit & { url: string } {
  return {
    url: `http://127.0.0.1${path}`,
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }
}

async function send(
  app: Awaited<ReturnType<typeof harness>>['app'],
  path: string,
  body: unknown,
): Promise<Response> {
  const { url, ...init } = post(path, body)
  return app.request(url, init)
}

describe('Path revisions over HTTP', () => {
  it('shows a pending proposal on the Project and applies it when accepted', async () => {
    const { app, learning } = await harness('kimi')
    const project = learning.createProject({
      title: 'Rust CLI',
      goal: 'Build a command-line tool in Rust',
      path: ['Install Rust'],
      nextStep: 'Install Rust',
    })
    const proposal = learning.proposePath(project.id, {
      path: ['Read and write files', 'Parse flags with clap'],
      nextStep: 'Read a file and print its line count',
      reason: 'You already know cargo, but file I/O tripped you up.',
    })

    const listed = (await (await app.request('http://127.0.0.1/projects')).json()) as {
      projects: Record<string, unknown>[]
    }
    expect(listed.projects.find((p) => p.id === project.id)).toMatchObject({
      path: ['Install Rust'],
      pathProposal: {
        id: proposal.id,
        path: ['Read and write files', 'Parse flags with clap'],
        reason: 'You already know cargo, but file I/O tripped you up.',
      },
    })

    const accepted = await send(app, `/projects/${project.id}/path-proposal/accept`, {
      proposalId: proposal.id,
    })
    expect(accepted.status).toBe(200)
    const body = (await accepted.json()) as Record<string, unknown>
    expect(body).toMatchObject({
      path: ['Read and write files', 'Parse flags with clap'],
      nextStep: 'Read a file and print its line count',
    })
    expect(body.pathProposal).toBeUndefined()
  })

  it('leaves the path alone when the proposal is dismissed', async () => {
    const { app, learning } = await harness('kimi')
    const project = learning.createProject({
      title: 'Rust CLI',
      goal: 'Build a command-line tool in Rust',
      path: ['Install Rust'],
      nextStep: null,
    })
    const proposal = learning.proposePath(project.id, {
      path: ['Parse flags with clap'],
      nextStep: null,
      reason: 'Skip setup; you have it.',
    })

    const dismissed = await send(app, `/projects/${project.id}/path-proposal/dismiss`, {
      proposalId: proposal.id,
    })
    expect(dismissed.status).toBe(200)
    expect(await dismissed.json()).toMatchObject({ path: ['Install Rust'] })
    expect(learning.readProject(project.id)?.pathProposal).toBeUndefined()
  })

  it('refuses to accept a proposal that is no longer pending', async () => {
    const { app, learning } = await harness('kimi')
    const project = learning.createProject({
      title: 'Rust CLI',
      goal: 'Build a command-line tool in Rust',
      path: ['Install Rust'],
      nextStep: null,
    })
    const first = learning.proposePath(project.id, {
      path: ['Parse flags'],
      nextStep: null,
      reason: 'First idea.',
    })
    learning.proposePath(project.id, {
      path: ['Read files'],
      nextStep: null,
      reason: 'Better idea.',
    })

    const stale = await send(app, `/projects/${project.id}/path-proposal/accept`, {
      proposalId: first.id,
    })
    expect(stale.status).toBe(409)
    expect(learning.readProject(project.id)?.path).toEqual(['Install Rust'])
  })
})

describe('Path revisions during a turn', () => {
  it('stores the tutor proposal, keeps answering, and announces it before done', async () => {
    const { app, learning } = await harness('kimi')
    const project = learning.createProject({
      title: 'Rust CLI',
      goal: 'Build a command-line tool in Rust',
      path: ['Install Rust', 'Write hello world'],
      nextStep: 'Install Rust',
    })
    const chat = learning.createChat(project.id)
    mockSequence([
      toolReply('propose_path_update', {
        path: ['Read and write files', 'Parse flags with clap'],
        nextStep: 'Read a file and print its line count',
        reason: 'You already use cargo daily; file I/O is the gap you named.',
      }),
      kimiChatReply('Since setup is old news for you, let us start with files.'),
    ])

    const events = await collect(app, chat.id, 'I use cargo at work but never touched files.')
    const names = events.map((event) => event.event)
    expect(names.slice(-2)).toEqual(['path-proposed', 'done'])
    const proposed = JSON.parse(events.at(-2)!.data) as Record<string, unknown>
    expect(proposed).toMatchObject({
      projectId: project.id,
      proposal: {
        path: ['Read and write files', 'Parse flags with clap'],
        reason: 'You already use cargo daily; file I/O is the gap you named.',
        sourceChatId: chat.id,
      },
    })
    expect(JSON.parse(events.at(-1)!.data)).toMatchObject({
      text: 'Since setup is old news for you, let us start with files.',
    })
    const stored = learning.readProject(project.id)
    expect(stored?.path).toEqual(['Install Rust', 'Write hello world'])
    expect(stored?.pathProposal?.nextStep).toBe('Read a file and print its line count')
    expect(stored?.pathProposal?.sourceChatId).toBe(chat.id)
  })

  it('does not offer the tool in a Standalone chat', async () => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    const requests = mockSequence([kimiChatReply('Sure.')])

    await collect(app, chat.id, 'What is a borrow?')
    expect(JSON.stringify(requests[0]?.tools ?? [])).not.toContain('propose_path_update')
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

describe('Planning guidance', () => {
  it('asks the learner where they stand until the tutor has suggested a path', async () => {
    const { app, learning } = await harness('kimi')
    const project = learning.createProject({
      title: 'Rust CLI',
      goal: 'Build a command-line tool in Rust',
      path: ['Install Rust'],
      nextStep: null,
    })
    const chat = learning.createChat(project.id)
    const requests = mockSequence([kimiChatReply('Where do you feel shakiest?')])

    await collect(app, chat.id, 'I want to build a CLI in Rust.')
    expect(systemPrompt(requests[0])).toContain('not quiz questions')

    await collect(app, chat.id, 'Mostly file handling.')
    expect(systemPrompt(requests[1])).toContain('You have not yet suggested a path')

    learning.proposePath(project.id, {
      path: ['Read and write files'],
      nextStep: null,
      reason: 'File handling is the gap you named.',
    })
    await collect(app, chat.id, 'Sounds good.')
    const after = systemPrompt(requests[2])
    expect(after).toContain('propose_path_update')
    expect(after).not.toContain('You have not yet suggested a path')
    expect(after).toContain('A suggestion is already waiting')
  })

  it('asks for a path again when an earlier suggestion left the Project with none', async () => {
    const { app, learning } = await harness('kimi')
    const project = learning.createProject({
      title: 'Rust CLI',
      goal: 'Build a command-line tool in Rust',
      path: [],
      nextStep: null,
    })
    const proposal = learning.proposePath(project.id, {
      path: ['Parse flags'],
      nextStep: null,
      reason: 'First idea.',
    })
    learning.decidePathProposal(project.id, proposal.id, 'dismiss')
    const chat = learning.createChat(project.id)
    const requests = mockSequence([kimiChatReply('Let us go.')])

    await collect(app, chat.id, 'Back again.')
    expect(systemPrompt(requests[0])).toContain('This Project has no path yet')
  })

  it('drops a pending suggestion when the learner edits the path', async () => {
    const { learning } = await harness('kimi')
    const project = learning.createProject({
      title: 'Rust CLI',
      goal: 'Build a command-line tool in Rust',
      path: ['Install Rust'],
      nextStep: null,
    })
    const proposal = learning.proposePath(project.id, {
      path: ['Parse flags'],
      nextStep: null,
      reason: 'Skip setup.',
    })
    learning.updateProject(project.id, { ...project, path: ['Write a parser'] })
    expect(learning.readProject(project.id)?.pathProposal).toBeUndefined()
    expect(learning.decidePathProposal(project.id, proposal.id, 'accept')).toBe('stale')
    expect(learning.readProject(project.id)?.path).toEqual(['Write a parser'])
  })
})
