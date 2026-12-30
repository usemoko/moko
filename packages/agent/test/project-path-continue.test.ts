import { setTimeout as sleep } from 'node:timers/promises'

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { Replay, scriptedProvider } from './teaching/adaptation'
import { teachingHarness } from './teaching/helpers'

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

function milestone(
  id: string,
  outcome: string,
  tags: string[],
  requires: string[] = [],
  extra = {},
) {
  return { id, outcome, conceptTags: tags, sources: [], requires, ...extra }
}

const STEPPED_GRAPH = {
  milestones: [
    milestone('frames', 'DataFrames', ['dataframes', 'schemas'], [], {
      steps: [
        { kind: 'practice', text: 'Filter a frame', conceptTags: ['dataframes'] },
        { kind: 'read', text: 'Read the DataFrame guide', conceptTags: [] },
        { kind: 'design', text: 'Sketch a schema', conceptTags: ['schemas'] },
        {
          kind: 'build',
          text: 'Build a tiny loader',
          conceptTags: ['schemas'],
          stage: 'Stage 1 of 2',
        },
      ],
    }),
    milestone('joins', 'Joins', ['joins'], ['frames']),
    milestone('partitions', 'Partitioning', ['partitioning'], ['frames']),
    milestone('pipeline', 'Pipeline', ['pipelines'], ['joins', 'partitions']),
  ],
  suggestedNext: 'frames',
}

type App = Awaited<ReturnType<typeof teachingHarness>>['app']

async function post(app: App, path: string, body: unknown): Promise<Response> {
  return app.request(`http://127.0.0.1${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

async function patch(app: App, path: string, body: unknown): Promise<Response> {
  return app.request(`http://127.0.0.1${path}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

async function graphProject() {
  const provider = scriptedProvider()
  const context = await teachingHarness()
  cleanups.push(context.cleanup)
  const { app, learning } = context
  const project = learning.createProject({
    title: 'PySpark',
    goal: 'Move into data engineering with PySpark',
    path: [],
    nextStep: null,
  })
  const proposal = learning.proposePath(project.id, {
    graph: STEPPED_GRAPH as never,
    reason: 'Drafted for the test.',
  })
  const accepted = await post(app, `/projects/${project.id}/path-proposal/accept`, {
    proposalId: proposal.id,
  })
  expect(accepted.status).toBe(200)
  const replay = new Replay(app, provider, 'placeholder')
  const read = async (): Promise<Record<string, any>> => {
    const response = await app.request('http://127.0.0.1/projects')
    const { projects } = (await response.json()) as { projects: Record<string, any>[] }
    return projects.find((p) => p.id === project.id)!
  }
  const ids = async () => {
    const project = await read()
    return {
      project,
      milestones: new Map<string, string>(
        project.graph.milestones.map((m: any) => [m.outcome, m.id]),
      ),
      steps: project.graph.milestones[0].steps.map((s: any) => s.id) as string[],
    }
  }
  return { app, learning, project, provider, replay, read, ids }
}

async function createChat(app: App, projectId: string, body?: unknown) {
  const response = await app.request(`http://127.0.0.1/projects/${projectId}/chats`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  expect(response.status).toBe(201)
  return (await response.json()) as { id: string; milestoneId?: string }
}

describe('Continue target on a graph Project', () => {
  it('targets the first unfinished step and reuses the latest ordinary Project chat', async () => {
    const { app, learning, project, provider, read, ids } = await graphProject()
    const { milestones, steps } = await ids()
    const frames = milestones.get('DataFrames')!

    expect((await read()).continueTarget).toEqual({
      kind: 'step',
      milestoneId: frames,
      stepId: steps[0],
    })

    const first = await createChat(app, project.id, {})
    await sleep(5)
    const latest = await createChat(app, project.id, {})
    await sleep(5)
    const planning = await createChat(app, project.id, {})
    const replay = new Replay(app, provider, planning.id)
    await replay.say('Setting a direction')

    const target = async () => (await read()).continueTarget
    expect(await target()).toEqual({
      kind: 'step',
      milestoneId: frames,
      stepId: steps[0],
      chatId: latest.id,
    })
    expect(first.id).not.toBe(latest.id)

    const chatReplay = new Replay(app, provider, latest.id)
    await chatReplay.attempt({ tags: ['dataframes'], outcome: 'partial' })
    expect(await target()).toMatchObject({ kind: 'step', stepId: steps[0], chatId: latest.id })

    await chatReplay.attempt({ tags: ['dataframes'], outcome: 'solved' })
    expect(await target()).toMatchObject({ kind: 'step', stepId: steps[1], chatId: latest.id })

    const ticked = await post(app, `/projects/${project.id}/path-marks/mark`, {
      targetKind: 'step',
      targetId: steps[1],
    })
    expect(ticked.status).toBe(200)
    expect(await target()).toMatchObject({ kind: 'step', stepId: steps[2] })

    expect(learning.createdByFiling(project.id)).toBe(false)
  })

  it('opens the latest chat on the Suggested next milestone once no step is left', async () => {
    const { app, project, provider, read, ids } = await graphProject()
    const { milestones, steps } = await ids()
    const frames = milestones.get('DataFrames')!

    const solve = async (chatId: string, tags: string[]) => {
      const replay = new Replay(app, provider, chatId)
      await replay.attempt({ tags, outcome: 'solved' })
    }

    const ordinary = await createChat(app, project.id, {})
    await solve(ordinary.id, ['dataframes'])
    await solve(ordinary.id, ['schemas'])
    for (const stepId of [steps[1], steps[2]]) {
      const ticked = await post(app, `/projects/${project.id}/path-marks/mark`, {
        targetKind: 'step',
        targetId: stepId,
      })
      expect(ticked.status).toBe(200)
    }
    const { project: finished } = await ids()
    expect(finished.progress).not.toHaveProperty('nextStepId')

    const initial = await read()
    expect(initial.continueTarget).toEqual({
      kind: 'chat',
      milestoneId: frames,
    })

    const onMilestone = await createChat(app, project.id, { milestoneId: frames })
    expect(onMilestone.milestoneId).toBe(frames)
    await sleep(5)
    const newerOrdinary = await createChat(app, project.id, {})
    expect((await read()).continueTarget).toEqual({
      kind: 'chat',
      milestoneId: frames,
      chatId: onMilestone.id,
    })
    expect(newerOrdinary.id).not.toBe(onMilestone.id)

    await sleep(5)
    const otherMilestone = await createChat(app, project.id, {
      milestoneId: milestones.get('Joins')!,
    })
    expect(otherMilestone.milestoneId).toBe(milestones.get('Joins'))
    expect((await read()).continueTarget).toEqual({
      kind: 'chat',
      milestoneId: frames,
      chatId: onMilestone.id,
    })

    await sleep(5)
    const resumed = await patch(app, `/chats/${ordinary.id}/milestone`, { milestoneId: frames })
    expect(resumed.status).toBe(200)
    expect(await resumed.json()).toMatchObject({ id: ordinary.id, milestoneId: frames })
    await sleep(5)
    await patch(app, `/chats/${ordinary.id}/milestone`, { milestoneId: frames })
    const afterAssociate = (await read()).continueTarget
    expect(afterAssociate).toEqual({
      kind: 'chat',
      milestoneId: frames,
      chatId: ordinary.id,
    })
  })

  it('rejects a milestone that is not on the Project graph', async () => {
    const { app, learning, project, provider, read, ids } = await graphProject()
    const { milestones } = await ids()
    const joins = milestones.get('Joins')!
    const created = await app.request(`http://127.0.0.1/projects/${project.id}/chats`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ milestoneId: 'nope' }),
    })
    expect(created.status).toBe(400)

    const chat = await createChat(app, project.id, {})
    const patched = await patch(app, `/chats/${chat.id}/milestone`, { milestoneId: 'nope' })
    expect(patched.status).toBe(400)

    const ok = await patch(app, `/chats/${chat.id}/milestone`, { milestoneId: joins })
    expect(ok.status).toBe(200)
    const cleared = await patch(app, `/chats/${chat.id}/milestone`, { milestoneId: null })
    expect(cleared.status).toBe(200)
    expect(await cleared.json()).not.toHaveProperty('milestoneId')
  })
})

describe('Continue on a flat Project', () => {
  it('stays absent so existing Projects behave as before', async () => {
    const context = await teachingHarness()
    cleanups.push(context.cleanup)
    const { app, learning } = context
    const project = learning.createProject({
      title: 'Rust CLI',
      goal: 'Build a command-line tool in Rust',
      path: ['Install Rust'],
      nextStep: 'Install Rust',
    })
    await createChat(app, project.id, {})
    const response = await app.request('http://127.0.0.1/projects')
    const { projects } = (await response.json()) as { projects: Record<string, any>[] }
    expect(projects.find((p) => p.id === project.id)).not.toHaveProperty('continueTarget')
  })
})
