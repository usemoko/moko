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

const SPARK_GRAPH = {
  milestones: [
    milestone('frames', 'DataFrames', ['dataframes']),
    milestone('joins', 'Joins', ['joins', 'shuffles'], ['frames']),
    milestone('partitions', 'Partitioning', ['partitioning'], ['frames']),
    milestone('pipeline', 'Pipeline', ['pipelines'], ['joins', 'partitions']),
  ],
  suggestedNext: 'frames',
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
