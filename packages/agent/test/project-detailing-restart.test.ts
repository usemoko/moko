import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createLearningStore } from '@moko/learning'
import type { LearningStore } from '@moko/learning'
import { afterEach, describe, expect, it } from 'vite-plus/test'

const GRAPH = {
  milestones: [
    { id: 'frames', outcome: 'DataFrames', conceptTags: ['dataframes'], sources: [], requires: [] },
    { id: 'joins', outcome: 'Joins', conceptTags: ['joins'], sources: [], requires: ['frames'] },
    {
      id: 'pipe',
      outcome: 'Pipeline',
      conceptTags: ['pipelines'],
      sources: [],
      requires: ['joins'],
    },
  ],
  suggestedNext: 'frames',
}

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

async function storeWithDirection(): Promise<{
  learning: LearningStore
  projectId: string
  frames: string
  reopen: () => LearningStore
}> {
  const dir = await mkdtemp(join(tmpdir(), 'moko-detailing-'))
  const path = join(dir, 'learning.db')
  const opened: LearningStore[] = [createLearningStore(path)]
  cleanups.push(async () => {
    for (const store of opened) store.close()
    await rm(dir, { recursive: true, force: true })
  })
  const learning = opened[0]!
  const project = learning.createProject({
    title: 'PySpark',
    goal: 'PySpark',
    path: [],
    nextStep: null,
  })
  const proposal = learning.proposePath(project.id, { graph: GRAPH as never, reason: 'Drafted.' })
  learning.decidePathProposal(project.id, proposal!.id, 'accept')
  const frames = learning.readProject(project.id)!.graph!.milestones[0]!.id
  const reopen = () => {
    opened.pop()!.close()
    const next = createLearningStore(path)
    opened.push(next)
    return next
  }
  return { learning, projectId: project.id, frames, reopen }
}

describe('Detailing across a restart', () => {
  it('turns drafting that was cut off by a restart into a failure the learner can retry', async () => {
    const { learning, projectId, frames, reopen } = await storeWithDirection()
    learning.setDetailing(projectId, frames)
    expect(learning.readProject(projectId)).toMatchObject({ detailing: frames })

    const after = reopen().readProject(projectId)!

    expect(after.detailing).toBeUndefined()
    expect(after.detailingError).toEqual({
      milestoneId: frames,
      message: 'Moko closed before they were ready',
    })
  })

  it('keeps a failed detailing after a restart', async () => {
    const { learning, projectId, frames, reopen } = await storeWithDirection()
    learning.setDetailing(projectId, frames)
    learning.setDetailingError(projectId, { milestoneId: frames, message: 'the model refused' })
    learning.setDetailing(projectId, undefined)

    const after = reopen().readProject(projectId)!

    expect(after.detailing).toBeUndefined()
    expect(after.detailingError).toEqual({ milestoneId: frames, message: 'the model refused' })
  })
})
