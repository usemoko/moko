import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import {
  diagnosedPlan,
  BRIEF,
  DRAFT,
  INTAKE,
  pythonProject,
  readProject,
  scriptModel,
  send,
  startPlan,
  systemPrompt,
  toolNames,
  turn,
} from './direction-helpers'
import { toolReply } from './kimi-turn-helpers'
import { kimiChatReply } from './kimi/helpers'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('The set-a-direction banner', () => {
  it('stays hidden for that Project once dismissed, and only that Project', async () => {
    const { app, learning, project } = await pythonProject()
    const other = learning.createProject({
      title: 'Rust',
      goal: 'learn rust',
      path: [],
      nextStep: null,
    })
    expect((await readProject(app, project.id)).directionBanner).toBe('shown')

    const response = await send(app, `/projects/${project.id}/direction/banner/dismiss`)
    expect(response.status).toBe(200)

    expect((await readProject(app, project.id)).directionBanner).toBe('dismissed')
    expect((await readProject(app, other.id)).directionBanner).toBe('shown')
  })
})

describe('The planning chat', () => {
  it('is an ordinary Project chat titled "Setting a direction", reused until it proposes', async () => {
    const { app, project } = await pythonProject()

    const chat = await startPlan(app, project.id)
    expect(chat.title).toBe('Setting a direction')
    expect((await startPlan(app, project.id)).id).toBe(chat.id)
    expect((await readProject(app, project.id)).directionPlan).toMatchObject({
      chatId: chat.id,
      stage: 'questions',
      lessEvidence: false,
    })
  })

  it('opens with one open-questions turn and no problem or check tools', async () => {
    const { app, project } = await pythonProject()
    const seen = scriptModel({ chat: [kimiChatReply("What's this for? Say skip to any.")] })
    const chat = await startPlan(app, project.id)

    const events = await turn(app, { chatId: chat.id, action: 'plan' })

    expect(events.at(-1)?.event).toBe('done')
    expect(seen.gist).toHaveLength(0)
    expect(seen.chat).toHaveLength(1)
    expect(toolNames(seen.chat![0]!)).toEqual(['read_chats'])
    expect(systemPrompt(seen.chat![0]!)).toContain('only when the learner names it')
    expect(systemPrompt(seen.chat![0]!)).toContain('skip')
    expect((await readProject(app, project.id)).directionPlan.stage).toBe('answers')
  })

  it("confirms a gist built only from the learner's own messages in earlier chats", async () => {
    const { app, learning, project } = await pythonProject()
    const earlier = learning.createChat(project.id)
    const reply = { provider: 'kimi-coding', account: 'key:0f3fa54a82d0560e', model: 'k3' }
    learning.commitTurn(earlier.id, 'I use pandas at work every day.', {
      ...reply,
      text: 'TUTOR-ONLY: pandas groupby is lazy-ish.',
    })
    learning.commitTurn(earlier.id, 'I only get five hours a week.', {
      ...reply,
      text: 'TUTOR-ONLY: noted.',
    })
    const seen = scriptModel({
      gist: 'Uses pandas daily; about five hours a week.',
      chat: [kimiChatReply('From earlier: pandas daily, five hours a week. Right?')],
    })
    const chat = await startPlan(app, project.id)

    await turn(app, { chatId: chat.id, action: 'plan' })

    expect(seen.gist).toHaveLength(1)
    const input = JSON.stringify(seen.gist![0]!.messages)
    expect(input).toContain('I only get five hours a week.')
    expect(input).toContain('I use pandas at work every day.')
    expect(input.indexOf('- I only get')).toBeLessThan(input.indexOf('- I use pandas'))
    expect(input).not.toContain('TUTOR-ONLY')
    expect(systemPrompt(seen.chat![0]!)).toContain('Uses pandas daily; about five hours a week.')
  })

  it('opens from a fresh chat card and falls back to raw messages for chats without one', async () => {
    const { app, learning, project } = await pythonProject()
    const reply = { provider: 'kimi-coding', account: 'key:0f3fa54a82d0560e', model: 'k3' }
    const carded = learning.createChat(project.id)
    learning.commitTurn(carded.id, 'RAW-CARDED-MESSAGE', { ...reply, text: 'Noted.' })
    learning.chatCards.save(carded.id, {
      text: 'CARD-TEXT: wants pandas for work.',
      provider: reply.provider,
      account: reply.account,
      coversMessageId: learning.chatCards.source(carded.id)!.lastMessageId,
      builtAt: 1,
    })
    const bare = learning.createChat(project.id)
    learning.commitTurn(bare.id, 'RAW-BARE-MESSAGE', { ...reply, text: 'Noted.' })
    const seen = scriptModel({ gist: 'Pandas.', chat: [kimiChatReply('What is this for?')] })
    const chat = await startPlan(app, project.id)

    await turn(app, { chatId: chat.id, action: 'plan' })

    const input = JSON.stringify(seen.gist![0]!.messages)
    expect(input).toContain('CARD-TEXT: wants pandas for work.')
    expect(input).not.toContain('- RAW-CARDED-MESSAGE')
    expect(input).toContain('- RAW-BARE-MESSAGE')
  })

  it('keeps a chat held with another account out of the gist until sharing is on', async () => {
    const { app, learning, project } = await pythonProject()
    const earlier = learning.createChat(project.id)
    learning.commitTurn(earlier.id, 'I use pandas at work every day.', {
      provider: 'openai',
      account: 'someone-else',
      model: 'm',
      text: 'Noted.',
    })
    const seen = scriptModel({
      gist: 'Uses pandas daily.',
      chat: [kimiChatReply('What is this for?')],
    })
    const chat = await startPlan(app, project.id)

    await turn(app, { chatId: chat.id, action: 'plan' })

    expect(seen.gist).toHaveLength(0)
  })
})

describe('Drafting from the planning chat', () => {
  it('drafts a proposal after the answers and the diagnostic, with a refined goal and things to remember', async () => {
    const { app, project, seen, chat } = await diagnosedPlan()

    const events = await turn(app, { chatId: chat.id, action: 'plan' })

    expect(events.map((event) => event.event)).toContain('path-proposed')
    expect(toolNames(seen.chat![1]!)).toEqual(['read_chats'])
    expect(toolNames(seen.chat!.at(-1)!)).toEqual(['read_chats'])
    const intake = JSON.stringify(seen.record_intake![0]!.messages)
    expect(intake).toContain('pandas at work')
    expect(intake).not.toContain('practice problem')
    expect(JSON.stringify(seen.submit_brief![0]!.messages)).toContain(INTAKE.summary)
    const after = await readProject(app, project.id)
    expect(after.pathProposal).toMatchObject({ sourceChatId: chat.id, reason: DRAFT.reason })
    expect(after.directionPlan).toMatchObject({
      stage: 'proposed',
      proposalId: after.pathProposal.id,
      lessEvidence: false,
      refinedGoal: INTAKE.goal,
      remember: INTAKE.remember,
    })
    expect(after.directionPlan.error).toBeUndefined()
  })

  it('shows why a failed draft failed, and the chat stays a Project chat after the cap', async () => {
    const { app, project, seen, chat } = await diagnosedPlan({ submit_brief: 'fail' })

    const first = await turn(app, { chatId: chat.id, action: 'plan' })
    expect(first.at(-1)?.event).toBe('done')
    const failed = await readProject(app, project.id)
    expect(failed.directionPlan).toMatchObject({ stage: 'draft', error: expect.any(String) })
    for (let answer = 1; ; answer += 1) {
      const events = await turn(app, { chatId: chat.id, text: `Try again ${answer}` })
      expect(events.at(-1)?.event).toBe('done')
      if ((await readProject(app, project.id)).directionPlan.stage === 'ended') break
      expect(answer).toBeLessThan(10)
    }
    const briefCalls = seen.submit_brief!.length
    expect(briefCalls).toBeGreaterThanOrEqual(2)

    await turn(app, { chatId: chat.id, text: 'What is a generator?' })

    expect(seen.submit_brief).toHaveLength(briefCalls)
    expect(toolNames(seen.chat!.at(-1)!)).toContain('ask_check_question')
  })
})

describe('"Just plan it"', () => {
  it('drafts before the answers, without unconfirmed earlier-chat facts, and says it rests on less evidence', async () => {
    const { app, learning, project } = await pythonProject()
    const earlier = learning.createChat(project.id)
    learning.commitTurn(earlier.id, 'I want to learn Django.', {
      provider: 'kimi-coding',
      account: 'default',
      model: 'k3',
      text: 'Nice.',
    })
    const seen = scriptModel({
      gist: 'Wants Django.',
      submit_brief: BRIEF,
      draft_graph: DRAFT,
      chat: [kimiChatReply('Earlier you said Django. Still right?')],
    })
    const chat = await startPlan(app, project.id)
    await turn(app, { chatId: chat.id, action: 'plan' })

    const response = await send(app, `/projects/${project.id}/direction/draft`, { chatId: chat.id })

    expect(response.status).toBe(200)
    expect(seen.record_intake).toBeUndefined()
    expect(JSON.stringify(seen.submit_brief![0]!.messages)).not.toContain('Django')
    const after = (await response.json()) as Record<string, any>
    expect(after.pathProposal.sourceChatId).toBe(chat.id)
    expect(after.directionPlan).toMatchObject({ stage: 'proposed', lessEvidence: true })
  })

  it('reports a failed draft instead of posting nothing', async () => {
    const { app, project } = await pythonProject()
    scriptModel({ submit_brief: 'fail' })
    const chat = await startPlan(app, project.id)

    const response = await send(app, `/projects/${project.id}/direction/draft`, { chatId: chat.id })

    expect(response.status).toBe(502)
    expect(((await response.json()) as { error: string }).error).toContain('submit_brief')
    expect((await readProject(app, project.id)).directionPlan.error).toContain('submit_brief')
  })
})

describe('The proposal card', () => {
  async function proposed() {
    const context = await diagnosedPlan()
    await turn(context.app, { chatId: context.chat.id, action: 'plan' })
    const project = await readProject(context.app, context.project.id)
    return { ...context, proposalId: project.pathProposal.id as string }
  }

  it('sets the graph and saves only the chosen Stated entries, leaving the goal alone', async () => {
    const { app, learning, project, proposalId } = await proposed()

    const response = await send(app, `/projects/${project.id}/direction/accept`, {
      proposalId,
      remember: ['About five hours a week'],
    })

    expect(response.status).toBe(200)
    const after = (await response.json()) as Record<string, any>
    expect(after.graph.milestones.map((m: any) => m.outcome)).toEqual(
      DRAFT.milestones.map((m) => m.outcome),
    )
    expect(after.goal).toBe('learn python')
    const stated = learning.profile
      .activeEntries()
      .filter((entry) => entry.kind === 'stated')
      .map((entry) => entry.text)
    expect(stated).toEqual(['About five hours a week'])
  })

  it('refuses to remember something the card did not offer', async () => {
    const { app, project, proposalId } = await proposed()

    const response = await send(app, `/projects/${project.id}/direction/accept`, {
      proposalId,
      remember: ['Is a world-class Spark expert'],
    })

    expect(response.status).toBe(400)
    expect((await readProject(app, project.id)).graph).toBeUndefined()
  })

  it('uses the refined goal only when chosen, joining the goal history', async () => {
    const { app, project } = await proposed()

    const kept = await send(app, `/projects/${project.id}/direction/goal`, { decision: 'keep' })
    expect(kept.status).toBe(200)
    expect((await readProject(app, project.id)).goal).toBe('learn python')

    const used = await send(app, `/projects/${project.id}/direction/goal`, { decision: 'use' })
    const after = (await used.json()) as Record<string, any>
    expect(after.goal).toBe(INTAKE.goal)
    expect(after.goalHistory.at(-1).goal).toBe(INTAKE.goal)
    expect(after.directionPlan.goalDecision).toBe('use')
  })
})

describe('An ordinary chat', () => {
  it('lets the tutor point at setting a direction when the Project has none', async () => {
    const { app, learning, project } = await pythonProject()
    const seen = scriptModel({ chat: [kimiChatReply('Sure.')] })
    const chat = learning.createChat(project.id)

    await turn(app, { chatId: chat.id, text: 'Can you make me a plan?' })

    expect(systemPrompt(seen.chat![0]!)).toContain('Set a direction')
  })
})

describe('Suggesting a change to the card', () => {
  it('redrafts the waiting first direction from a change request in the same chat', async () => {
    const { app, project, chat } = await diagnosedPlan()
    await turn(app, { chatId: chat.id, action: 'plan' })
    const first = (await readProject(app, project.id)).pathProposal
    const ids = first.graph.milestones.map((m: any) => m.id as string)
    const seen = scriptModel({
      submit_brief: BRIEF,
      draft_graph: {
        milestones: [
          { id: ids[0], outcome: 'Stream data lazily with generators', concepts: ['generators'] },
          { id: ids[1], outcome: 'Transform DataFrames in PySpark', concepts: ['dataframes'] },
          { id: ids[2], outcome: 'Load one table into a warehouse', concepts: ['pipelines'] },
        ],
        newConcepts: [],
        suggestedNext: ids[0],
        reason: 'You asked for something smaller than a whole pipeline.',
      },
      chat: [
        toolReply('propose_path_update', {
          change: 'Make the pipeline milestone smaller',
          why: 'The learner wants a smaller last milestone.',
          milestoneIds: [ids[2]],
        }),
        kimiChatReply('I redrafted it without the pipeline.'),
      ],
    })

    const events = await turn(app, {
      chatId: chat.id,
      text: 'About the suggested direction: the pipeline is too big',
    })

    expect(events.map((event) => event.event)).toContain('path-proposed')
    expect(toolNames(seen.chat![0]!)).toContain('propose_path_update')
    const after = await readProject(app, project.id)
    expect(after.graph).toBeUndefined()
    expect(after.pathProposal).toMatchObject({
      sourceChatId: chat.id,
      reason: 'You asked for something smaller than a whole pipeline.',
    })
    expect(after.pathProposal.graph.milestones.map((m: any) => m.outcome)).toContain(
      'Load one table into a warehouse',
    )
  })
})
