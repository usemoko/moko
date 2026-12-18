import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { collect, toolReply } from './kimi-turn-helpers'
import {
  SPARK_BRIEF,
  SPARK_DRAFT,
  readProject,
  resetWeb,
  scriptModel,
  send,
  sparkProject,
} from './path-drafting-helpers'

afterEach(() => {
  vi.unstubAllGlobals()
  resetWeb()
})

const GUIDE = SPARK_BRIEF.sources[0]!
const PAPER = SPARK_BRIEF.sources[1]!

describe('The research pass', () => {
  it('drops submit_brief sources Moko cannot fetch and puts verified ones on milestones', async () => {
    const { app, project } = await sparkProject()
    const seen = scriptModel({
      submit_brief: {
        ...SPARK_BRIEF,
        sources: [
          ...SPARK_BRIEF.sources,
          {
            id: 'blog',
            title: 'Joins at scale',
            url: 'https://made-up.example/joins',
            kind: 'blog',
            feasible: true,
          },
          { id: 'book', title: 'Learning Spark', kind: 'book', feasible: true },
        ],
        edges: [
          ...SPARK_BRIEF.edges,
          { concept: 'joins', requires: 'partitioning', source: 'blog' },
        ],
      },
      draft_graph: {
        ...SPARK_DRAFT,
        milestones: SPARK_DRAFT.milestones.map((m) =>
          m.id === 'joins'
            ? { ...m, source: 'blog' }
            : m.id === 'pipe'
              ? { ...m, source: 'book' }
              : m,
        ),
      },
    })

    const response = await send(app, `/projects/${project.id}/direction/draft`, {})
    expect(response.status).toBe(200)

    const proposal = (await readProject(app, project.id)).pathProposal
    const sourcesOf = (outcome: string) =>
      proposal.graph.milestones.find((m: any) => m.outcome === outcome).sources
    expect(sourcesOf('Shape data with DataFrames')).toEqual([
      { url: GUIDE.url, title: GUIDE.title, kind: 'docs' },
    ])
    expect(sourcesOf('Explain lineage recovery')).toEqual([
      { url: PAPER.url, title: PAPER.title, author: PAPER.author, date: PAPER.date, kind: 'paper' },
    ])
    expect(sourcesOf('Join two DataFrames')).toEqual([])
    expect(sourcesOf('Run a batch pipeline')).toEqual([])
    expect(proposal.grounding).toBe('registry')
    expect(proposal.checked).toEqual([GUIDE.title, PAPER.title])

    const draftPrompt = JSON.stringify(seen.draft_graph![0])
    expect(draftPrompt).not.toContain('Joins at scale')
    expect(draftPrompt).not.toContain('Learning Spark')
    expect(draftPrompt).toContain('joins requires partitioning (judgment)')
  })
})

describe('Grounding without checked sources', () => {
  it('labels the direction not checked when nothing in the brief could be fetched', async () => {
    const { app, project } = await sparkProject()
    scriptModel({
      submit_brief: SPARK_BRIEF,
      draft_graph: SPARK_DRAFT,
      web: Object.fromEntries(
        SPARK_BRIEF.sources.map((s) => [s.url, () => new Response('gone', { status: 404 })]),
      ),
    })

    await send(app, `/projects/${project.id}/direction/draft`, {})

    const proposal = (await readProject(app, project.id)).pathProposal
    expect(proposal.grounding).toBe('none')
    expect(proposal).not.toHaveProperty('checked')
    expect(proposal.graph.milestones.every((m: any) => m.sources.length === 0)).toBe(true)
  })
})

const PYPI = 'https://pypi.org/pypi/pyspark/json'

describe('The free floor', () => {
  it('puts registry facts in the brief over the versions the model remembers', async () => {
    const { app, project } = await sparkProject()
    const seen = scriptModel({
      research: [
        toolReply('lookup_package', { registry: 'pypi', name: 'pyspark' }),
        toolReply('submit_brief', SPARK_BRIEF),
      ],
      draft_graph: SPARK_DRAFT,
      web: { [PYPI]: () => Response.json({ info: { version: '4.0.1' } }) },
    })

    await send(app, `/projects/${project.id}/direction/draft`, {})

    expect(JSON.stringify(seen.submit_brief![1])).toContain('pyspark 4.0.1')
    const draftPrompt = JSON.stringify(seen.draft_graph![0])
    expect(draftPrompt).toContain('pyspark 4.0.1 (PyPI)')
    expect(draftPrompt).not.toContain('pyspark 3.5')
    const proposal = (await readProject(app, project.id)).pathProposal
    expect(proposal.checked).toEqual([GUIDE.title, PAPER.title, 'PyPI pyspark'])
    expect(proposal.grounding).toBe('registry')
  })

  it('stops looking things up after five searches', async () => {
    const { app, project } = await sparkProject()
    const lookup = toolReply('lookup_package', { registry: 'pypi', name: 'pyspark' })
    const seen = scriptModel({
      research: [
        ...Array.from({ length: 7 }, () => lookup),
        toolReply('submit_brief', SPARK_BRIEF),
      ],
      draft_graph: SPARK_DRAFT,
      web: { [PYPI]: () => Response.json({ info: { version: '4.0.1' } }) },
    })

    await send(app, `/projects/${project.id}/direction/draft`, {})

    expect(seen.web!.filter((call) => call.url === PYPI)).toHaveLength(5)
    expect((await readProject(app, project.id)).pathProposal).toBeDefined()
  })
})

describe('What the research pass sees', () => {
  it('gets the goal, Stated entries and the confirmed gist, never sources, folders or chats', async () => {
    const { app, learning, project } = await sparkProject()
    const folder = await mkdtemp(join(tmpdir(), 'moko-research-'))
    try {
      await writeFile(join(folder, 'pipeline.py'), 'FOLDER_CONTENT_MARKER = 1\n')
      scriptModel({ submit_brief: SPARK_BRIEF, draft_graph: SPARK_DRAFT })
      expect(
        (await send(app, `/projects/${project.id}/repo`, { rootPath: folder }, 'PUT')).status,
      ).toBe(200)
      expect(
        (
          await send(app, `/projects/${project.id}/sources`, {
            kind: 'text',
            name: 'Team notes',
            text: 'PROJECT_SOURCE_MARKER about our cluster.',
          })
        ).status,
      ).toBe(201)
      expect(
        (await send(app, '/profile/entries', { text: 'Five years writing pandas' })).status,
      ).toBe(201)
      const chat = learning.createChat(project.id)
      await collect(app, chat.id, 'UNCONFIRMED_CHAT_MARKER at work')

      const seen = scriptModel({ submit_brief: SPARK_BRIEF, draft_graph: SPARK_DRAFT })
      await send(app, `/projects/${project.id}/direction/draft`, {
        gist: 'They batch-process logs nightly',
      })

      const research = JSON.stringify(seen.submit_brief)
      expect(research).toContain('Move into data engineering with PySpark')
      expect(research).toContain('Five years writing pandas')
      expect(research).toContain('They batch-process logs nightly')
      for (const marker of [
        'PROJECT_SOURCE_MARKER',
        'Team notes',
        'FOLDER_CONTENT_MARKER',
        'pipeline.py',
        folder,
        'UNCONFIRMED_CHAT_MARKER',
      ]) {
        expect(research).not.toContain(marker)
      }
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  })
})
