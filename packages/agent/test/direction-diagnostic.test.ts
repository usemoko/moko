import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { MAX_PLAN_TURNS } from '../src/drafting/planning'
import { detectToolchains } from '../src/runner/code-runner'
import {
  answeredPlan,
  BRIEF,
  DRAFT,
  practiceItem,
  pythonProject,
  readProject,
  scriptModel,
  send,
  startPlan,
  systemPrompt,
  toolNames,
  turn,
} from './direction-helpers'
import type { App, Seen } from './direction-helpers'
import { toolReply } from './kimi-turn-helpers'
import { kimiChatReply } from './kimi/helpers'

afterEach(() => {
  vi.unstubAllGlobals()
})

const ANSWERS = 'Data engineering. A year of pandas at work. Five hours a week.'

async function practiceId(app: App, chatId: string): Promise<string> {
  const response = await app.request(`http://127.0.0.1/chats/${chatId}/practice`)
  return ((await response.json()) as { problem: { id: string } }).problem.id
}

describe('The diagnostic', () => {
  it('starts after the answers, and its first item is a Practice problem', async () => {
    const { app, project, seen, chat } = await answeredPlan({
      chat: [kimiChatReply('Three quick ones.')],
    })
    seen.replies.push(
      kimiChatReply('Got it. A few short problems next.'),
      toolReply('propose_practice_problem', {
        statement: 'Sum the even numbers in a list.',
        solution: 'sum(x for x in xs if x % 2 == 0)',
        tags: ['comprehensions'],
      }),
    )

    const answered = await turn(app, { chatId: chat.id, text: ANSWERS })

    expect(answered.map((event) => event.event)).not.toContain('path-proposed')
    expect(seen.submit_brief).toBeUndefined()
    const waiting = await readProject(app, project.id)
    expect(waiting.directionPlan).toMatchObject({
      stage: 'diagnostic',
      diagnostic: { items: 0, next: 'practice' },
    })

    const posed = await turn(app, { chatId: chat.id, action: 'practice' })

    expect(posed.map((event) => event.event)).toContain('practice')
    const call = seen.chat!.at(-1)!
    expect(toolNames(call)).toEqual(['propose_practice_problem'])
    expect(systemPrompt(call)).toContain('diagnostic')
    const open = await readProject(app, project.id)
    expect(open.directionPlan.diagnostic).toEqual({ items: 1 })
    expect(await practiceId(app, chat.id)).toEqual(expect.any(String))
  })

  it('refuses a Prediction check as the first item', async () => {
    const { app, chat } = await answeredPlan({ chat: [kimiChatReply('Three quick ones.')] })
    await turn(app, { chatId: chat.id, text: ANSWERS })

    const response = await send(app, '/chat', { chatId: chat.id, action: 'prediction-check' })

    expect(response.status).toBe(409)
  })
})

function lastPrompt(seen: Seen): string {
  return systemPrompt(seen.chat!.at(-1)!)
}

function posingPrompt(seen: Seen): string {
  return systemPrompt(seen.chat!.at(-2)!)
}

async function diagnosing(probes = false) {
  const context = await answeredPlan({ chat: [kimiChatReply('Three quick ones.')] })
  if (probes) {
    const javascript = (await detectToolchains()).filter((t) => t.language === 'javascript')
    context.learning.execution.recordToolchains(javascript)
    context.learning.execution.setConsent(true)
  }
  context.seen.replies.push(kimiChatReply('Got it. A few short problems next.'))
  await turn(context.app, { chatId: context.chat.id, text: ANSWERS })
  const plan = async () =>
    (await readProject(context.app, context.project.id)).directionPlan as Record<string, any>
  return { ...context, plan }
}

describe('The adaptive bracket', () => {
  it('goes easier after a miss and stops once it has a solve and a miss', async () => {
    const { app, seen, chat, plan } = await diagnosing()

    await practiceItem(app, seen, chat.id, 'not_yet')
    expect((await plan()).diagnostic).toEqual({ items: 1, next: 'practice' })

    await practiceItem(app, seen, chat.id, 'partial')
    expect(posingPrompt(seen)).toContain('easier')
    expect((await plan()).diagnostic).toEqual({ items: 2, next: 'practice' })

    await practiceItem(app, seen, chat.id, 'solved')
    expect(posingPrompt(seen)).toContain('easier')
    expect((await plan()).diagnostic).toEqual({ items: 3, next: 'draft' })
  })

  it('goes harder after each solve and stops after four items', async () => {
    const { app, seen, chat, plan } = await diagnosing()

    for (let item = 1; item <= 4; item += 1) {
      await practiceItem(app, seen, chat.id, 'solved')
      if (item > 1) expect(posingPrompt(seen)).toContain('harder')
    }

    expect((await plan()).diagnostic).toEqual({ items: 4, next: 'draft' })
  })

  it('probes with a Prediction check after a code problem, and drafts from both results', async () => {
    const { app, learning, seen, chat, plan } = await diagnosing(true)
    await practiceItem(app, seen, chat.id, 'solved', {
      solution: 'console.log(1 + 2)',
      language: 'javascript',
      tests: [{ stdin: '', expectedStdout: '3\n' }],
    })
    expect((await plan()).diagnostic).toEqual({ items: 1, next: 'prediction-check' })
    seen.replies.push(
      toolReply('ask_prediction_check', {
        question: 'What does this print?',
        language: 'javascript',
        code: "console.log([3, 1, 2].sort().join(','))",
        tag: 'comprehensions',
      }),
    )

    const probed = await turn(app, { chatId: chat.id, action: 'prediction-check' })

    expect(probed.at(-1)?.event).toBe('done')
    expect(toolNames(seen.chat!.at(-1)!)).toEqual(['ask_prediction_check'])
    expect(lastPrompt(seen)).toContain('harder')
    expect((await plan()).diagnostic).toEqual({ items: 2 })
    const checkId = learning.predictions.latest(chat.id)!.id
    const predicted = await send(app, `/chats/${chat.id}/prediction-checks/${checkId}/prediction`, {
      prediction: '3,2,1',
    })
    expect(predicted.status).toBe(200)
    expect((await plan()).diagnostic).toEqual({ items: 2, next: 'draft' })

    seen.replies.push(kimiChatReply('Drafting from those.'))
    const drafted = await turn(app, { chatId: chat.id, action: 'plan' })

    expect(drafted.map((event) => event.event)).toContain('path-proposed')
    const draftInput = JSON.stringify(seen.draft_graph![0]!.messages)
    expect(draftInput).toContain('Practice problem, solved')
    expect(draftInput).toContain('Prediction check, missed')
    expect((await plan()).lessEvidence).toBe(false)
  })

  it('says a plan drafted mid-bracket rests on less evidence', async () => {
    const { app, project, seen, chat } = await diagnosing()
    await practiceItem(app, seen, chat.id, 'solved')

    const response = await send(app, `/projects/${project.id}/direction/draft`, { chatId: chat.id })

    expect(response.status).toBe(200)
    const after = (await response.json()) as Record<string, any>
    expect(after.directionPlan).toMatchObject({ stage: 'proposed', lessEvidence: true })
  })
})

describe('The turn cap', () => {
  it('drafts from the evidence so far once the cap is reached, and says it rests on less evidence', async () => {
    const { app, learning, seen, chat, plan } = await diagnosing()
    await practiceItem(app, seen, chat.id, 'solved')
    learning.plans.update(chat.id, { turns: MAX_PLAN_TURNS })
    seen.replies.push(kimiChatReply('Out of turns, so drafting from what we have.'))

    const events = await turn(app, { chatId: chat.id, text: 'Anything else?' })

    expect(events.map((event) => event.event)).toContain('path-proposed')
    expect(JSON.stringify(seen.draft_graph![0]!.messages)).toContain('Practice problem, solved')
    expect(await plan()).toMatchObject({ stage: 'proposed', lessEvidence: true })
  })

  it('says a "Just plan it" after an ended plan rests on less evidence', async () => {
    const { app, learning, project, seen, chat } = await diagnosing()
    await practiceItem(app, seen, chat.id, 'solved')
    learning.plans.update(chat.id, { stage: 'ended' })

    const response = await send(app, `/projects/${project.id}/direction/draft`, { chatId: chat.id })

    expect(response.status).toBe(200)
    const after = (await response.json()) as Record<string, any>
    expect(after.directionPlan).toMatchObject({ stage: 'proposed', lessEvidence: true })
  })
})

describe('The forced prediction-check action', () => {
  it('poses a Prediction check with only that tool in an ordinary chat', async () => {
    const { app, learning, project } = await pythonProject()
    const seen = scriptModel({
      chat: [
        toolReply('ask_prediction_check', {
          question: 'What does this print?',
          language: 'python',
          code: 'print(sorted([3, 1, 2]))',
        }),
      ],
    })
    const chat = learning.createChat(project.id)

    const events = await turn(app, { chatId: chat.id, action: 'prediction-check' })

    expect(events.at(-1)?.event).toBe('done')
    expect(toolNames(seen.chat![0]!)).toEqual(['ask_prediction_check'])
    expect(learning.predictions.latest(chat.id)).toMatchObject({ outcome: 'pending' })
    const again = await send(app, '/chat', { chatId: chat.id, action: 'prediction-check' })
    expect(again.status).toBe(409)
  })

  it('fails the turn when the model answers in text instead', async () => {
    const { app, learning, project } = await pythonProject()
    scriptModel({ chat: [kimiChatReply('sorted() returns a new list.')] })
    const chat = learning.createChat(project.id)

    const events = await turn(app, { chatId: chat.id, action: 'prediction-check' })

    expect(events.at(-1)?.event).toBe('error')
    expect(learning.predictions.latest(chat.id)).toBeUndefined()
  })
})

describe('Existing evidence', () => {
  it('skips concepts already Demonstrated, and the tutor says so', async () => {
    const context = await answeredPlan({ chat: [kimiChatReply('Three quick ones.')] })
    const { app, learning, project, seen, chat } = context
    const earlier = learning.createChat(project.id)
    for (let round = 0; round < 2; round += 1) {
      await practiceItem(app, seen, earlier.id, 'solved', { tags: ['loops'] })
    }
    seen.replies.push(kimiChatReply('You have loops down, so I will skip them.'))

    await turn(app, { chatId: chat.id, text: ANSWERS })

    const answers = lastPrompt(seen)
    expect(answers).toContain('Demonstrated')
    expect(answers).toContain('loops')
    await practiceItem(app, seen, chat.id, 'solved')
    expect(posingPrompt(seen)).toContain('loops')
    await send(app, `/projects/${project.id}/direction/draft`, { chatId: chat.id })
    expect(JSON.stringify(seen.draft_graph![0]!.messages)).toContain(
      'Already Demonstrated in this Project: loops',
    )
  })
})

describe('Setting a new direction', () => {
  async function graphProject() {
    const context = await pythonProject()
    const { app, learning, project } = context
    const proposal = learning.proposePath(project.id, {
      graph: {
        milestones: [
          { id: 'a', outcome: 'Write loops', conceptTags: ['loops'], sources: [], requires: [] },
          {
            id: 'b',
            outcome: 'Use generators',
            conceptTags: ['generators'],
            sources: [],
            requires: ['a'],
          },
          {
            id: 'c',
            outcome: 'Read a CSV',
            conceptTags: ['csv'],
            sources: [],
            requires: ['a'],
          },
        ],
        suggestedNext: 'a',
      },
      reason: 'First direction.',
    } as never)
    expect(
      (await send(app, `/projects/${project.id}/path-proposal/accept`, { proposalId: proposal.id }))
        .status,
    ).toBe(200)
    const ids = new Map<string, string>(
      (await readProject(app, project.id)).graph.milestones.map((m: any) => [m.outcome, m.id]),
    )
    const loops = ids.get('Write loops')!
    const marked = await send(app, `/projects/${project.id}/path-marks/mark`, {
      targetKind: 'milestone',
      targetId: loops,
    })
    expect(marked.status).toBe(200)
    return { ...context, loops, csv: ids.get('Read a CSV')! }
  }

  it('shows the planning chat and the draft the current graph, and keeps marks on reused ids', async () => {
    const { app, project, loops, csv } = await graphProject()
    const seen = scriptModel({
      submit_brief: BRIEF,
      draft_graph: {
        ...DRAFT,
        milestones: [
          { id: loops, outcome: 'Write loops', concepts: ['loops'] },
          ...DRAFT.milestones,
        ],
      },
      chat: [kimiChatReply('What should change?')],
    })
    const chat = await startPlan(app, project.id)

    await turn(app, { chatId: chat.id, action: 'plan' })

    const questions = systemPrompt(seen.chat![0]!)
    expect(questions).toContain(`${loops}: Write loops`)
    expect(questions).toContain('moved-on')
    const drafted = await send(app, `/projects/${project.id}/direction/draft`, { chatId: chat.id })
    expect(drafted.status).toBe(200)
    const draftInput = JSON.stringify(seen.draft_graph![0]!.messages)
    expect(draftInput).toContain(`${loops}: Write loops`)
    expect(draftInput).toContain(csv)
    const proposalId = ((await drafted.json()) as Record<string, any>).pathProposal.id

    const accepted = await send(app, `/projects/${project.id}/direction/accept`, {
      proposalId,
      remember: [],
    })

    const after = (await accepted.json()) as Record<string, any>
    expect(after.graph.milestones.map((m: any) => m.id)).toContain(loops)
    expect(after.graph.milestones.map((m: any) => m.id)).not.toContain(csv)
    expect(after.progress.milestones.find((m: any) => m.id === loops)).toMatchObject({
      movedOn: true,
    })
  })
})
