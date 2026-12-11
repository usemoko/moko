import { createLearningStore } from '@moko/learning'
import { describe, expect, it } from 'vite-plus/test'

import { matchProject, prepareChatFiling } from '../src/routes/chat/filing-tool'

const RUST = {
  id: 'rust',
  title: 'Rust ownership',
  goal: 'Understand borrowing and lifetimes in Rust',
}
const SQL = { id: 'sql', title: 'SQL joins', goal: 'Write correct joins across several tables' }

async function file(filing: ReturnType<typeof prepareChatFiling>, title: string, goal: string) {
  return filing.tool.execute('call', { title, goal })
}

describe('matchProject', () => {
  it('matches on shared title and goal terms', () => {
    expect(
      matchProject({ title: 'Rust lifetimes', goal: 'Learn how borrowing works', keywords: [] }, [
        SQL,
        RUST,
      ]),
    ).toBe('rust')
  })

  it('returns nothing for a single shared word or unrelated goals', () => {
    expect(
      matchProject({ title: 'Rust macros', goal: 'Write macro_rules', keywords: [] }, [RUST, SQL]),
    ).toBe(undefined)
    expect(
      matchProject({ title: 'Orchids', goal: 'Grow orchids indoors', keywords: [] }, [RUST, SQL]),
    ).toBe(undefined)
  })
})

describe('match keywords', () => {
  it('matches a synonym through keywords the earlier filing stored', async () => {
    const store = createLearningStore(':memory:')
    const first = store.createChat()
    const filing = prepareChatFiling(store, first)
    await filing.tool.execute('call', {
      title: 'Rust ownership',
      goal: 'Know who owns each value',
      keywords: ['rust', 'ownership', 'borrow checker', 'lifetimes', 'memory safety'],
    })
    const created = await filing.apply()
    expect(created).toMatchObject({ createdProject: true })

    const second = store.createChat()
    const again = prepareChatFiling(store, second)
    await again.tool.execute('call', {
      title: 'Fighting the borrow checker',
      goal: 'Stop getting move errors',
      keywords: ['borrow checker', 'lifetimes', 'move semantics'],
    })
    expect(await again.apply()).toMatchObject({
      projectId: created?.projectId,
      createdProject: false,
    })
  })

  it('does not match on a few generic words that are not shared keywords', () => {
    const interviewPrep = {
      id: 'prep',
      title: 'Coding Interview Preparation',
      goal: 'Build the problem-solving, data-structure and algorithm skills needed for coding interviews.',
      keywords: ['coding interviews', 'coding patterns', 'javascript', 'hash maps', 'big o'],
    }
    const strudel = {
      title: 'Learn Strudel',
      goal: 'Make music by live coding patterns in Strudel',
      keywords: ['strudel', 'live coding', 'music', 'patterns', 'javascript', 'rhythm'],
    }
    expect(matchProject(strudel, [interviewPrep])).toBeUndefined()
  })

  it('matches a hand-made Project on its path steps', () => {
    expect(
      matchProject(
        { title: 'Window functions', goal: 'Rank rows', keywords: ['window', 'partition'] },
        [{ ...SQL, keywords: ['window functions over partitions'] }],
      ),
    ).toBe('sql')
  })
})

describe('file_chat', () => {
  it('moves a Standalone chat into the matching Project', async () => {
    const store = createLearningStore(':memory:')
    const project = store.createProject({ ...RUST, path: [], nextStep: null })
    const chat = store.createChat()
    const filing = prepareChatFiling(store, chat)
    await file(filing, 'Borrowing in Rust', 'Understand lifetimes')
    expect(await filing.apply()).toMatchObject({
      projectId: project.id,
      previousProjectId: null,
      createdProject: false,
    })
    expect(store.listChats()[0]?.projectId).toBe(project.id)
  })

  it('creates a Project when nothing matches, and files once per turn', async () => {
    const store = createLearningStore(':memory:')
    store.createProject({ ...SQL, path: [], nextStep: null })
    const chat = store.createChat()
    const filing = prepareChatFiling(store, chat)
    await file(filing, 'Orchid care', 'Keep orchids blooming indoors')
    const second = await file(filing, 'Other', 'Other goal')
    expect(second).toMatchObject({ isError: true })
    const filed = await filing.apply()
    expect(filed).toMatchObject({ projectTitle: 'Orchid care', createdProject: true })
    expect(store.listChats()[0]?.projectId).toBe(filed?.projectId)
  })

  it('does nothing when the chat already sits in the matching Project or never filed', async () => {
    const store = createLearningStore(':memory:')
    const project = store.createProject({ ...RUST, path: [], nextStep: null })
    const chat = store.createChat(project.id)
    const filing = prepareChatFiling(store, chat)
    expect(await filing.apply()).toBeUndefined()
    await file(filing, 'Rust borrowing', 'Understand lifetimes')
    expect(await filing.apply()).toBeUndefined()
    expect(store.listProjects()).toHaveLength(1)
  })
})
