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
      matchProject({ title: 'Rust lifetimes', goal: 'Learn how borrowing works' }, [SQL, RUST]),
    ).toBe('rust')
  })

  it('returns nothing for a single shared word or unrelated goals', () => {
    expect(matchProject({ title: 'Rust macros', goal: 'Write macro_rules' }, [RUST, SQL])).toBe(
      undefined,
    )
    expect(matchProject({ title: 'Orchids', goal: 'Grow orchids indoors' }, [RUST, SQL])).toBe(
      undefined,
    )
  })
})

describe('file_chat', () => {
  it('moves a Standalone chat into the matching Project', async () => {
    const store = createLearningStore(':memory:')
    const project = store.createProject({ ...RUST, path: [], nextStep: null })
    const chat = store.createChat()
    const filing = prepareChatFiling(store, chat)
    await file(filing, 'Borrowing in Rust', 'Understand lifetimes')
    expect(filing.apply()).toMatchObject({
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
    const filed = filing.apply()
    expect(filed).toMatchObject({ projectTitle: 'Orchid care', createdProject: true })
    expect(store.listChats()[0]?.projectId).toBe(filed?.projectId)
  })

  it('does nothing when the chat already sits in the matching Project or never filed', async () => {
    const store = createLearningStore(':memory:')
    const project = store.createProject({ ...RUST, path: [], nextStep: null })
    const chat = store.createChat(project.id)
    const filing = prepareChatFiling(store, chat)
    expect(filing.apply()).toBeUndefined()
    await file(filing, 'Rust borrowing', 'Understand lifetimes')
    expect(filing.apply()).toBeUndefined()
    expect(store.listProjects()).toHaveLength(1)
  })
})
