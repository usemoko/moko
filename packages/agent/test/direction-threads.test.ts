import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import {
  practiceItem,
  pythonProject,
  readProject,
  scriptModel,
  send,
  startPlan,
  systemPrompt,
  turn,
} from './direction-helpers'
import type { Script } from './direction-helpers'
import { toolReply } from './kimi-turn-helpers'
import { kimiChatReply } from './kimi/helpers'

afterEach(() => {
  vi.unstubAllGlobals()
})

const patchThread = (
  app: Awaited<ReturnType<typeof pythonProject>>['app'],
  chatId: string,
  thread: string | null,
) =>
  app.request(`http://127.0.0.1/chats/${chatId}/thread`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ thread }),
  })

const REPLY = { provider: 'kimi-coding', account: 'key:0f3fa54a82d0560e', model: 'k3' }

const BRIEF = {
  sources: [{ id: 'docs', title: 'Go tour', kind: 'docs', feasible: true }],
  versions: [{ name: 'go', version: '1.25' }],
  concepts: [
    { tag: 'arrays' },
    { tag: 'dynamic programming' },
    { tag: 'goroutines' },
    { tag: 'rpc' },
    { tag: 'raft' },
  ],
  edges: [
    { concept: 'dynamic programming', requires: 'arrays', judgment: true },
    { concept: 'rpc', requires: 'goroutines', judgment: true },
    { concept: 'raft', requires: 'rpc', judgment: true },
  ],
}

const STEPS = [
  { kind: 'practice', text: 'Two-pointer sweep over a sorted array' },
  { kind: 'read', text: 'Read on sliding windows' },
]

const DRAFT = {
  milestones: [
    {
      id: 'arr',
      outcome: 'Solve array problems',
      concepts: ['arrays'],
      thread: 'DSA',
      steps: STEPS,
    },
    {
      id: 'dp',
      outcome: 'Solve DP problems',
      concepts: ['dynamic programming'],
      thread: 'DSA',
      end: true,
    },
    { id: 'go', outcome: 'Write concurrent Go', concepts: ['goroutines'], thread: 'Go' },
    { id: 'rpc', outcome: 'Call services over RPC', concepts: ['rpc'], thread: 'Go' },
    { id: 'raft', outcome: 'Build a Raft log', concepts: ['raft'], thread: 'Go', end: true },
  ],
  suggestedNext: 'arr',
  reason: 'The two threads run side by side.',
}

async function threadedProject(script: Script = {}) {
  const context = await pythonProject()
  const { learning, project } = context
  const dsa = learning.createChat(project.id)
  learning.commitTurn(dsa.id, 'I grind interview problems on arrays.', { ...REPLY, text: 'OK.' })
  const go = learning.createChat(project.id)
  learning.commitTurn(go.id, 'I am learning Go for distributed systems.', {
    ...REPLY,
    text: 'OK.',
  })
  const seen = scriptModel({
    gist: 'Two threads: DSA interview practice, and Go for distributed systems.',
    intake: {
      summary: 'DSA for interviews, and Go for distributed-systems roles.',
      remember: [],
      threads: [
        { name: 'DSA', new: false, chatIds: [dsa.id] },
        { name: 'Go', new: false, chatIds: [go.id] },
      ],
    },
    submit_brief: BRIEF,
    draft_graph: DRAFT,
    chat: [kimiChatReply('I see two threads: DSA and Go. Right?')],
    ...script,
  })
  const chat = await startPlan(context.app, project.id)
  await turn(context.app, { chatId: chat.id, action: 'plan' })
  seen.replies.push(kimiChatReply('Planning around both. A few problems next.'))
  await turn(context.app, { chatId: chat.id, text: 'Yes, both. Two separate goals.' })
  return { ...context, seen, chat, dsa, go }
}

async function proposedThreads() {
  const context = await threadedProject()
  const { app, seen, chat } = context
  for (const outcome of ['solved', 'solved', 'not_yet', 'not_yet'] as const) {
    await practiceItem(app, seen, chat.id, outcome)
  }
  seen.replies.push(kimiChatReply('Drafting from those.'))
  await turn(app, { chatId: chat.id, action: 'plan' })
  const proposal = (await readProject(app, context.project.id)).pathProposal
  return { ...context, proposal }
}

describe('Threads in setting a direction', () => {
  it('names the threads it found, asks to confirm them, and stores the confirmed ones', async () => {
    const { app, project, seen, dsa, go } = await threadedProject()

    expect(systemPrompt(seen.chat![0]!)).toContain('name each one and ask whether')
    const intake = JSON.stringify(seen.record_intake![0]!.messages)
    expect(intake).toContain(dsa.id)
    expect(intake).toContain(go.id)
    expect((await readProject(app, project.id)).directionPlan.threads).toEqual([
      { name: 'DSA', new: false, chatIds: [dsa.id] },
      { name: 'Go', new: false, chatIds: [go.id] },
    ])
  })

  it('alternates diagnostic items between threads, pitching each from its own last result', async () => {
    const { app, seen, chat } = await threadedProject()
    const posed: string[] = []
    for (const outcome of ['solved', 'not_yet', 'not_yet'] as const) {
      const before = seen.chat!.length
      await practiceItem(app, seen, chat.id, outcome)
      posed.push(systemPrompt(seen.chat![before]!))
    }

    expect(posed[0]).toContain('on the thread "DSA"')
    expect(posed[1]).toContain('on the thread "Go"')
    expect(posed[1]).toContain('first item on this thread')
    expect(posed[2]).toContain('on the thread "DSA"')
    expect(posed[2]).toContain('solved the last item on this thread ("Problem 2')
  })

  it('skips a thread the learner is new to', async () => {
    const context = await pythonProject()
    const dsa = context.learning.createChat(context.project.id)
    context.learning.commitTurn(dsa.id, 'Interview practice.', { ...REPLY, text: 'OK.' })
    scriptModel({
      intake: {
        summary: 'DSA, and new to Go.',
        remember: [],
        threads: [
          { name: 'DSA', new: false, chatIds: [dsa.id] },
          { name: 'Go', new: true, chatIds: [] },
        ],
      },
      chat: [kimiChatReply('Questions.'), kimiChatReply('Problems next.')],
    })
    const chat = await startPlan(context.app, context.project.id)
    await turn(context.app, { chatId: chat.id, action: 'plan' })
    await turn(context.app, { chatId: chat.id, text: 'DSA, and I am new to Go.' })

    expect(context.learning.plans.forChat(chat.id)?.threads).toHaveLength(2)
    expect(context.learning.planDiagnostic(chat.id)).toMatchObject({ next: 'practice' })
    expect(context.learning.planDiagnostic(chat.id)?.thread).toBeUndefined()
  })

  it('drafts one end milestone per thread, each milestone labelled with one thread', async () => {
    const { proposal, seen } = await proposedThreads()

    const prompt = (seen.draft_graph![0]!.messages as { content: unknown }[])
      .map((message) => String(message.content))
      .join('\n')
    expect(prompt).toContain('Threads: "DSA", "Go"')
    const milestones = proposal.graph.milestones as Record<string, any>[]
    expect(milestones.map((m) => m.thread)).toEqual(['DSA', 'DSA', 'Go', 'Go', 'Go'])
    const required = new Set(milestones.flatMap((m) => m.requires as string[]))
    const ends = milestones.filter((m) => !required.has(m.id)).map((m) => m.outcome)
    expect(ends).toEqual(['Solve DP problems', 'Build a Raft log'])
  })

  it('joins a thread milestone nothing builds on into that thread end', async () => {
    const context = await threadedProject({
      submit_brief: { ...BRIEF, edges: BRIEF.edges.filter((edge) => edge.concept !== 'raft') },
      draft_graph: {
        ...DRAFT,
        milestones: DRAFT.milestones.map((m) =>
          m.id === 'raft' ? { ...m, end: undefined } : m.id === 'rpc' ? { ...m, end: true } : m,
        ),
      },
    })
    const { app, seen, chat } = context
    seen.replies.push(kimiChatReply('Drafting now.'))
    await turn(app, { chatId: chat.id, action: 'plan' })

    const graph = (await readProject(app, context.project.id)).pathProposal.graph
    const byOutcome = new Map(graph.milestones.map((m: any) => [m.outcome, m]))
    const rpc = byOutcome.get('Call services over RPC') as Record<string, any>
    const raft = byOutcome.get('Build a Raft log') as Record<string, any>
    expect(rpc.requires).toContain(raft.id)
  })

  it('redrafts one thread and leaves the other thread untouched, showing only that change', async () => {
    const { app, project, chat, proposal } = await proposedThreads()
    const milestones = proposal.graph.milestones as Record<string, any>[]
    const id = (outcome: string) => milestones.find((m) => m.outcome === outcome)!.id as string
    const seen = scriptModel({
      submit_brief: BRIEF,
      draft_graph: {
        milestones: [
          {
            id: id('Solve array problems'),
            outcome: 'Changed by the model',
            concepts: ['arrays'],
            thread: 'DSA',
          },
          {
            id: id('Solve DP problems'),
            outcome: 'Solve DP problems',
            concepts: ['dynamic programming'],
            thread: 'DSA',
            end: true,
          },
          {
            id: id('Write concurrent Go'),
            outcome: 'Write concurrent Go',
            concepts: ['goroutines'],
            thread: 'Go',
          },
          {
            id: id('Call services over RPC'),
            outcome: 'Call services over gRPC',
            concepts: ['rpc'],
            thread: 'Go',
          },
          {
            id: id('Build a Raft log'),
            outcome: 'Build a Raft log',
            concepts: ['raft'],
            thread: 'Go',
            end: true,
          },
        ],
        newConcepts: [],
        suggestedNext: id('Solve array problems'),
        reason: 'Swapped RPC for gRPC.',
      },
      chat: [
        toolReply('propose_path_update', {
          change: 'Use gRPC for the RPC milestone',
          why: 'The learner works with gRPC.',
          milestoneIds: [id('Call services over RPC')],
        }),
        kimiChatReply('Redrafted the Go thread.'),
      ],
    })

    await turn(app, { chatId: chat.id, text: 'Make the RPC one about gRPC' })

    expect(seen.draft_graph).toHaveLength(1)
    const after = (await readProject(app, project.id)).pathProposal
    const dsa = (after.graph.milestones as Record<string, any>[]).filter((m) => m.thread === 'DSA')
    expect(dsa).toEqual(milestones.filter((m) => m.thread === 'DSA'))
    expect(after.changes).toEqual([
      {
        kind: 'renamed',
        milestoneId: id('Call services over RPC'),
        outcome: 'Call services over gRPC',
      },
    ])
  })

  it('stores the thread labels on the planning chats once accepted', async () => {
    const { app, learning, project, proposal, dsa, go } = await proposedThreads()

    const response = await send(app, `/projects/${project.id}/direction/accept`, {
      proposalId: proposal.id,
      remember: [],
    })

    expect(response.status).toBe(200)
    expect(learning.chatCards.threadOf(dsa.id)).toBe('DSA')
    expect(learning.chatCards.threadOf(go.id)).toBe('Go')
  })

  it('moves a Project chat to a thread or back to unsorted, and clears it on leaving the Project', async () => {
    const { app, learning, project } = await pythonProject()
    const chat = learning.createChat(project.id)

    const labelled = await patchThread(app, chat.id, 'Go')
    expect(labelled.status).toBe(200)
    expect(await labelled.json()).toMatchObject({ id: chat.id, thread: 'Go' })

    const cleared = await patchThread(app, chat.id, null)
    expect((await cleared.json()) as object).not.toHaveProperty('thread')

    await patchThread(app, chat.id, 'Go')
    await app.request(`http://127.0.0.1/chats/${chat.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectId: null }),
    })
    expect(learning.chatCards.threadOf(chat.id)).toBeNull()
    const standalone = await patchThread(app, chat.id, 'Go')
    expect(standalone.status).toBe(404)
  })

  it('adds a new thread through a change request', async () => {
    const { app, project, chat, proposal } = await proposedThreads()
    await send(app, `/projects/${project.id}/direction/accept`, {
      proposalId: proposal.id,
      remember: [],
    })
    const graph = (await readProject(app, project.id)).graph
    const id = (outcome: string) =>
      graph.milestones.find((m: any) => m.outcome === outcome).id as string
    const seen = scriptModel({
      submit_brief: BRIEF,
      draft_graph: {
        milestones: [
          ...DRAFT.milestones.map((m) => ({ ...m, id: id(m.outcome), steps: undefined })),
          {
            id: 'sql',
            outcome: 'Write window queries',
            concepts: ['window functions'],
            thread: 'SQL',
            end: true,
          },
        ],
        newConcepts: [{ tag: 'window functions', requires: [] }],
        suggestedNext: id('Solve array problems'),
        reason: 'Added a SQL thread.',
      },
      chat: [
        toolReply('propose_path_update', {
          change: 'Add a SQL thread',
          why: 'The learner has been practising SQL.',
          milestoneIds: [],
        }),
        kimiChatReply('Added it.'),
      ],
    })

    await turn(app, { chatId: chat.id, text: 'Add a thread for my SQL chats.' })

    expect(seen.draft_graph).toHaveLength(1)
    const after = (await readProject(app, project.id)).pathProposal
    expect(after.changes).toEqual([
      { kind: 'added', milestoneId: expect.any(String), outcome: 'Write window queries' },
    ])
    expect(after.graph.milestones.at(-1)).toMatchObject({ thread: 'SQL' })
  })
})
