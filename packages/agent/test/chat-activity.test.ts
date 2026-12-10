import { createLearningStore } from '@moko/learning'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

const REPLY = { text: 'ok', provider: 'anthropic', account: 'a', model: 'm' }
const PLAN = { title: 'Rust', goal: 'Learn ownership', path: ['Borrowing'], nextStep: null }

afterEach(() => {
  vi.useRealTimers()
})

describe('chat and Project activity', () => {
  it('orders chats and Projects by latest message, not creation', () => {
    vi.useFakeTimers()
    const store = createLearningStore(':memory:')
    vi.setSystemTime(1_000)
    const older = store.createChat()
    const project = store.createProject(PLAN)
    vi.setSystemTime(2_000)
    const newer = store.createChat()
    const other = store.createProject({ ...PLAN, title: 'Go' })
    expect(store.listChats().map((chat) => chat.id)).toEqual([newer.id, older.id])

    vi.setSystemTime(3_000)
    const inProject = store.createChat(project.id)
    vi.setSystemTime(4_000)
    expect(store.commitTurn(older.id, 'hi', REPLY)).toBe(true)
    expect(store.commitTurn(inProject.id, 'hi', REPLY)).toBe(true)

    const chats = store.listChats()
    expect(chats[0]?.lastActivityAt).toBe(4_000)
    expect(chats.map((chat) => chat.id).slice(-1)).toEqual([newer.id])
    const projects = store.listProjects()
    expect(projects.map((p) => p.id)).toEqual([project.id, other.id])
    expect(projects[0]?.lastActivityAt).toBe(4_000)
    expect(projects[1]?.lastActivityAt).toBe(2_000)
  })
})
