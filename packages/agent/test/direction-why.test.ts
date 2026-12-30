import { describe, expect, it } from 'vite-plus/test'

import { pythonProject, readProject, send } from './direction-helpers'
import type { App } from './direction-helpers'

const BRIEF = {
  goal: 'learn python',
  sources: [
    {
      id: 'docs',
      title: 'Python docs: itertools',
      url: 'https://docs.python.org/3/library/itertools.html',
      kind: 'docs',
      feasible: true,
    },
  ],
  versions: [],
  concepts: [
    { tag: 'loops', summary: 'for and while over sequences' },
    { tag: 'generators', summary: 'yield and lazy iteration' },
    { tag: 'csv' },
  ],
  edges: [
    { concept: 'generators', requires: 'loops', source: 'docs' },
    { concept: 'csv', requires: 'loops', judgment: true },
  ],
}

const GRAPH = {
  milestones: [
    { id: 'a', outcome: 'Write loops', conceptTags: ['loops'], sources: [], requires: [] },
    {
      id: 'b',
      outcome: 'Use generators',
      conceptTags: ['generators'],
      sources: [],
      requires: ['a'],
    },
    { id: 'c', outcome: 'Read a CSV', conceptTags: ['csv'], sources: [], requires: ['a'] },
  ],
  suggestedNext: 'a',
}

async function acceptedGraph(withBrief: boolean) {
  const context = await pythonProject()
  const { app, learning, project } = context
  const briefId = withBrief ? learning.recordPathBrief(project.id, 'hosted', BRIEF) : undefined
  const proposal = learning.proposePath(project.id, {
    graph: GRAPH,
    reason: 'First direction.',
    ...(briefId === undefined ? {} : { briefId }),
  } as never)
  const accepted = await send(app, `/projects/${project.id}/path-proposal/accept`, {
    proposalId: proposal.id,
  })
  expect(accepted.status).toBe(200)
  const ids = new Map<string, string>(
    (await readProject(app, project.id)).graph.milestones.map((m: any) => [m.outcome, m.id]),
  )
  return { ...context, ids }
}

async function why(app: App, projectId: string, milestoneId: string) {
  return app.request(`http://127.0.0.1/projects/${projectId}/milestones/${milestoneId}/why`)
}

describe('Why is this here?', () => {
  it("reads the milestone's concepts and cited prerequisites from the brief behind the path", async () => {
    const { app, project, ids } = await acceptedGraph(true)

    const response = await why(app, project.id, ids.get('Use generators')!)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      grounding: 'hosted',
      concepts: [{ tag: 'generators', summary: 'yield and lazy iteration' }],
      prerequisites: [
        {
          concept: 'generators',
          requires: 'loops',
          source: {
            title: 'Python docs: itertools',
            url: 'https://docs.python.org/3/library/itertools.html',
          },
        },
      ],
    })
  })

  it("marks a prerequisite with no source as the tutor's own judgment", async () => {
    const { app, project, ids } = await acceptedGraph(true)

    const body = await (await why(app, project.id, ids.get('Read a CSV')!)).json()

    expect(body.prerequisites).toEqual([{ concept: 'csv', requires: 'loops' }])
  })

  it('says there is no brief when the path was not drafted from one', async () => {
    const { app, project, ids } = await acceptedGraph(false)

    const body = await (await why(app, project.id, ids.get('Write loops')!)).json()

    expect(body).toEqual({ grounding: 'none', concepts: [{ tag: 'loops' }], prerequisites: [] })
  })

  it('refuses an unknown milestone', async () => {
    const { app, project } = await acceptedGraph(true)

    expect((await why(app, project.id, 'nope')).status).toBe(404)
  })
})
