import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { Replay, scriptedProvider } from './teaching/adaptation'
import { teachingHarness, teachingPrompt } from './teaching/helpers'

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

const SPARK_GRAPH = {
  milestones: [
    milestone('frames', 'DataFrames', ['dataframes']),
    milestone('joins', 'Joins', ['joins', 'shuffles'], ['frames']),
    milestone('partitions', 'Partitioning', ['partitioning'], ['frames']),
    milestone('pipeline', 'Pipeline', ['pipelines'], ['joins', 'partitions']),
  ],
  suggestedNext: 'frames',
}

type App = Awaited<ReturnType<typeof teachingHarness>>['app']

function mark(app: App, projectId: string, action: 'mark' | 'unmark', body: unknown) {
  return app.request(`http://127.0.0.1/projects/${projectId}/path-marks/${action}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

async function directionProject(graph: unknown = SPARK_GRAPH) {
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
    graph: graph as never,
    reason: 'Drafted for the test.',
  })
  const accepted = await app.request(
    `http://127.0.0.1/projects/${project.id}/path-proposal/accept`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ proposalId: proposal.id }),
    },
  )
  expect(accepted.status).toBe(200)
  const created = await app.request(`http://127.0.0.1/projects/${project.id}/chats`, {
    method: 'POST',
  })
  const chat = (await created.json()) as { id: string }
  const replay = new Replay(app, provider, chat.id)
  const read = async (): Promise<Record<string, any>> => {
    const response = await app.request('http://127.0.0.1/projects')
    const { projects } = (await response.json()) as { projects: Record<string, any>[] }
    return projects.find((p) => p.id === project.id)!
  }
  const ids = async (): Promise<Map<string, string>> => {
    const { graph: current } = await read()
    return new Map(current.milestones.map((m: any) => [m.outcome, m.id]))
  }
  const progressOf = async (outcome: string): Promise<Record<string, any>> => {
    const id = (await ids()).get(outcome)
    return (await read()).progress.milestones.find((m: any) => m.id === id)
  }
  return { app, learning, project, replay, read, ids, progressOf }
}

describe('Shown', () => {
  it('is derived from the latest two independent solves on every tag and lapses when attempts go partial', async () => {
    const { replay, progressOf } = await directionProject()

    expect(await progressOf('DataFrames')).toMatchObject({
      status: 'suggested-next',
      shown: false,
      demonstratedTags: [],
      missingTags: ['dataframes'],
    })

    await replay.attempt({ tags: ['dataframes'], outcome: 'solved' })
    expect((await progressOf('DataFrames')).shown).toBe(false)
    await replay.attempt({ tags: ['dataframes'], outcome: 'solved' })
    expect(await progressOf('DataFrames')).toMatchObject({
      status: 'shown',
      shown: true,
      demonstratedTags: ['dataframes'],
      missingTags: [],
    })
    expect(await progressOf('DataFrames')).not.toHaveProperty('lapse')

    await replay.attempt({ tags: ['dataframes'], outcome: 'partial' })
    const lapsed = await progressOf('DataFrames')
    expect(lapsed).toMatchObject({ status: 'suggested-next', shown: false })
    expect(lapsed.lapse).toBe('Recent attempts on dataframes were partial')
  })
})

describe('Moved on', () => {
  it('follows the latest mark, names the tags without evidence and never counts as evidence', async () => {
    const { app, project, ids, progressOf } = await directionProject()
    const frames = (await ids()).get('DataFrames')!
    const evidence = async () =>
      (await app.request(`http://127.0.0.1/projects/${project.id}/independence`)).json()
    const before = await evidence()

    const marked = await mark(app, project.id, 'mark', {
      targetKind: 'milestone',
      targetId: frames,
    })
    expect(marked.status).toBe(200)
    expect(await progressOf('DataFrames')).toMatchObject({
      status: 'moved-on-not-shown',
      shown: false,
      movedOn: true,
      demonstratedTags: [],
      missingTags: ['dataframes'],
    })
    expect(await progressOf('Joins')).toMatchObject({ status: 'available', available: true })
    expect(await evidence()).toEqual(before)

    await mark(app, project.id, 'unmark', { targetKind: 'milestone', targetId: frames })
    expect(await progressOf('DataFrames')).toMatchObject({
      status: 'suggested-next',
      movedOn: false,
    })
    expect(await progressOf('Joins')).toMatchObject({ status: 'after', after: [frames] })

    const unknown = await mark(app, project.id, 'mark', {
      targetKind: 'milestone',
      targetId: 'nope',
    })
    expect(unknown.status).toBe(404)
  })
})

const STEPPED_GRAPH = {
  ...SPARK_GRAPH,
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
    ...SPARK_GRAPH.milestones.slice(1),
  ],
}

describe('Steps of the Suggested next', () => {
  it('derive attempted, solved and ticked, and the next unfinished step', async () => {
    const { app, project, read, replay, progressOf } = await directionProject(STEPPED_GRAPH)
    const steps = (await read()).graph.milestones[0].steps.map((s: { id: string }) => s.id)
    const [practice, reading, design, build] = steps
    const state = async () => {
      const progress = await progressOf('DataFrames')
      return Object.fromEntries(progress.steps.map((s: any) => [s.id, s.state]))
    }
    const nextStep = async () => (await read()).progress.nextStepId

    expect(await state()).toEqual({
      [practice]: 'not-started',
      [reading]: 'not-started',
      [design]: 'not-started',
      [build]: 'not-started',
    })
    expect(await nextStep()).toBe(practice)

    await replay.attempt({ tags: ['dataframes'], outcome: 'partial' })
    expect((await state())[practice]).toBe('attempted')
    expect(await nextStep()).toBe(practice)

    await replay.attempt({ tags: ['dataframes'], outcome: 'solved', help: 'assisted' })
    expect((await state())[practice]).toBe('solved')
    expect(await nextStep()).toBe(reading)

    const ticked = await mark(app, project.id, 'mark', { targetKind: 'step', targetId: reading })
    expect(ticked.status).toBe(200)
    expect((await state())[reading]).toBe('ticked')
    expect(await nextStep()).toBe(design)

    await mark(app, project.id, 'mark', { targetKind: 'step', targetId: design })
    expect(await nextStep()).toBe(build)
    await mark(app, project.id, 'unmark', { targetKind: 'step', targetId: reading })
    expect(await nextStep()).toBe(reading)

    const practiceTick = await mark(app, project.id, 'mark', {
      targetKind: 'step',
      targetId: practice,
    })
    expect(practiceTick.status).toBe(409)
    expect(await progressOf('DataFrames')).toMatchObject({ shown: false, demonstratedTags: [] })
  })
})

describe('Step state counts only attempts made for the step', () => {
  it('ignores attempts on its tags from before the step existed', async () => {
    const provider = scriptedProvider()
    const context = await teachingHarness()
    cleanups.push(context.cleanup)
    const { app, learning } = context
    const project = learning.createProject({
      title: 'PySpark',
      goal: 'PySpark',
      path: [],
      nextStep: null,
    })
    const early = learning.createChat(project.id)
    const before = new Replay(app, provider, early.id)
    await before.attempt({ tags: ['dataframes'], outcome: 'solved' })
    await new Promise((resolve) => setTimeout(resolve, 5))
    const proposal = learning.proposePath(project.id, {
      graph: STEPPED_GRAPH as never,
      reason: 'Drafted after a diagnostic.',
    })
    learning.decidePathProposal(project.id, proposal!.id, 'accept')
    const frames = () => learning.readProject(project.id)!.progress!.milestones[0]!
    const practice = () => frames().steps!.find((s) => s.id === frames().steps![0]!.id)!.state

    expect(practice()).toBe('not-started')

    await before.attempt({ tags: ['dataframes'], outcome: 'partial' })
    expect(practice()).toBe('attempted')
  })

  it('moves through Build stages in order, one solved attempt per stage', async () => {
    const graph = {
      ...SPARK_GRAPH,
      milestones: [
        milestone('frames', 'DataFrames', ['dataframes'], [], {
          steps: [
            {
              kind: 'build',
              text: 'Load rows',
              conceptTags: ['dataframes'],
              stage: 'Stage 1 of 2',
            },
            {
              kind: 'build',
              text: 'Filter rows',
              conceptTags: ['dataframes'],
              stage: 'Stage 2 of 2',
            },
          ],
        }),
        ...SPARK_GRAPH.milestones.slice(1),
      ],
    }
    const { replay, progressOf } = await directionProject(graph)
    const states = async () =>
      (await progressOf('DataFrames')).steps.map((s: { state: string }) => s.state)

    await replay.attempt({ tags: ['dataframes'], outcome: 'partial' })
    expect(await states()).toEqual(['attempted', 'not-started'])
    await replay.attempt({ tags: ['dataframes'], outcome: 'solved' })
    expect(await states()).toEqual(['solved', 'not-started'])
    await replay.attempt({ tags: ['dataframes'], outcome: 'not_yet' })
    expect(await states()).toEqual(['solved', 'attempted'])
    await replay.attempt({ tags: ['dataframes'], outcome: 'solved' })
    expect(await states()).toEqual(['solved', 'solved'])
  })
})

describe('Pick what is next', () => {
  it('preselects the Available milestone that opens the most, naming only milestones it fully unblocks', async () => {
    const graph = {
      ...SPARK_GRAPH,
      milestones: [
        ...SPARK_GRAPH.milestones,
        milestone('streams', 'Streaming', ['streaming'], ['partitions']),
        milestone('windows', 'Windowing', ['windows'], ['partitions']),
      ],
    }
    const { app, project, ids, read } = await directionProject(graph)
    const id = await ids()
    expect((await read()).progress).not.toHaveProperty('pickNext')

    await mark(app, project.id, 'mark', { targetKind: 'milestone', targetId: id.get('DataFrames') })
    expect((await read()).progress.pickNext).toEqual({
      milestoneIds: [id.get('Joins'), id.get('Partitioning')],
      preselected: id.get('Partitioning'),
      reason: 'Opens Streaming and Windowing',
    })
  })

  it('breaks a tie by draft order, and names nothing still blocked by another prerequisite', async () => {
    const { app, project, ids, read } = await directionProject()
    const id = await ids()
    await mark(app, project.id, 'mark', { targetKind: 'milestone', targetId: id.get('DataFrames') })
    expect((await read()).progress.pickNext).toMatchObject({
      preselected: id.get('Joins'),
      reason: 'Next in the drafted order',
    })
  })
})

describe('Concept tags from a direction', () => {
  it('seeds the milestone tags on accept and caps the scope at the path tags plus 10', async () => {
    const { replay } = await directionProject()
    const scopeTags = async () => {
      await replay.say('Overview please')
      const prompt = teachingPrompt(replay.provider.api.messages.at(-1)!)
      const line = prompt.split('\n').find((l) => l.startsWith('Concept tags in this scope: '))
      return line?.replace('Concept tags in this scope: ', '').split(', ')
    }
    const seeded = ['dataframes', 'joins', 'shuffles', 'partitioning', 'pipelines']
    expect(await scopeTags()).toEqual(seeded)

    await replay.attempt({ tags: ['Joins', 'extra 0'] })
    for (let index = 1; index < 6; index += 1) {
      await replay.attempt({ tags: [`extra ${index}a`, `extra ${index}b`] })
    }
    const tags = await scopeTags()
    expect(tags).toHaveLength(15)
    expect(tags!.slice(0, 5)).toEqual(seeded)
    expect(tags).toContain('extra-0')
    expect(tags).toContain('extra-5a')
    expect(tags).not.toContain('extra-5b')
  })
})

describe('Renaming or merging a Concept tag', () => {
  it('rewrites the tag on milestones and steps, so the milestone can still become Shown', async () => {
    const { app, replay, read, progressOf } = await directionProject(STEPPED_GRAPH)
    const edit = (action: string, body: unknown) =>
      app.request(`http://127.0.0.1/chats/${replay.chatId}/policy/tags/${action}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    await replay.attempt({ tags: ['dataframes'], outcome: 'solved' })
    await replay.attempt({ tags: ['dataframes'], outcome: 'solved' })
    await replay.attempt({ tags: ['schemas'], outcome: 'solved' })
    await replay.attempt({ tags: ['schemas'], outcome: 'solved' })

    expect((await edit('rename', { from: 'dataframes', to: 'frames' })).status).toBe(200)
    expect((await edit('merge', { from: 'schemas', into: 'frames' })).status).toBe(200)

    const frames = (await read()).graph.milestones[0]
    expect(frames.conceptTags).toEqual(['frames'])
    expect(frames.steps.map((s: { conceptTags: string[] }) => s.conceptTags)).toEqual([
      ['frames'],
      [],
      ['frames'],
      ['frames'],
    ])
    expect((await progressOf('DataFrames')).status).toBe('shown')
  })
})

describe('The tutor on a direction', () => {
  it('is told when to bring up Moved on, how to treat a milestone the learner knows, and to announce a new Shown once', async () => {
    const { replay } = await directionProject()
    await replay.say('What should I do today?')
    const prompt = teachingPrompt(replay.provider.api.messages.at(-1)!)
    expect(prompt).toContain(
      'Mention a milestone that is "Moved on, not shown yet" only when it bears on what the learner asks.',
    )
    expect(prompt).toContain(
      'When the learner says they already know a milestone that is not Shown, offer one problem on it or remind them they can mark it "I\'ve moved on"; do not request a change for it.',
    )
    expect(prompt).toContain(
      'When the Project context says the Suggested next just became Shown, say so once, in one line naming the choices.',
    )
  })
})

describe('End of path', () => {
  it('is reported once every milestone is Shown or Moved on, listing the ones not shown', async () => {
    const { app, project, ids, read, replay, progressOf } = await directionProject()
    const id = await ids()
    await replay.attempt({ tags: ['dataframes'], outcome: 'solved' })
    await replay.attempt({ tags: ['dataframes'], outcome: 'solved' })
    for (const outcome of ['DataFrames', 'Joins', 'Partitioning']) {
      await mark(app, project.id, 'mark', { targetKind: 'milestone', targetId: id.get(outcome) })
    }
    expect((await progressOf('DataFrames')).status).toBe('shown')
    expect((await read()).progress).not.toHaveProperty('endOfPath')

    await mark(app, project.id, 'mark', { targetKind: 'milestone', targetId: id.get('Pipeline') })
    const { progress } = await read()
    expect(progress.endOfPath).toEqual({
      notShown: [id.get('Joins'), id.get('Partitioning'), id.get('Pipeline')],
    })
    expect(progress).not.toHaveProperty('pickNext')
  })
})
