import { createLearningStore } from '@moko/learning'
import { describe, expect, it } from 'vite-plus/test'

const A = { provider: 'anthropic', account: 'a', model: 'm' }
const B = { provider: 'openai', account: 'b', model: 'm' }
const PLAN = {
  title: 'Rust',
  goal: 'Learn ownership',
  path: [],
  nextStep: null,
}

function seeded() {
  const store = createLearningStore(':memory:')
  const project = store.createProject(PLAN)
  const other = store.createProject({ ...PLAN, title: 'Garden' })
  return { store, project, other }
}

describe('sibling chats', () => {
  it('shows only chats held with the reader account while sharing is off', () => {
    const { store, project } = seeded()
    const mine = store.createChat(project.id)
    const theirs = store.createChat(project.id)
    const current = store.createChat(project.id)
    store.commitTurn(mine.id, 'borrowing', { ...A, text: 'A reference.' })
    store.commitTurn(theirs.id, 'lifetimes', { ...B, text: 'A scope.' })
    const scope = { ...A, excludeChatId: current.id }

    const seen = store.siblingChats(project.id, scope)
    expect(seen.chats.map((chat) => chat.id)).toEqual([mine.id])
    expect(seen.hidden).toBe(1)
    expect(store.siblingChat(theirs.id, scope)).toBeUndefined()
    expect(store.searchSiblingChats(project.id, scope, 'lifetimes', 5)).toEqual([])

    store.chatSharing.set(true)
    expect(store.siblingChats(project.id, scope).chats).toHaveLength(2)
    expect(store.siblingChat(theirs.id, scope)?.id).toBe(theirs.id)
    expect(store.searchSiblingChats(project.id, scope, 'lifetimes', 5)).toHaveLength(1)
  })

  it('sees nothing without a reader unless sharing is on', () => {
    const { store, project } = seeded()
    const chat = store.createChat(project.id)
    store.commitTurn(chat.id, 'borrowing', { ...A, text: 'A reference.' })
    expect(store.siblingChats(project.id, {}).chats).toEqual([])
    store.chatSharing.set(true)
    expect(store.siblingChats(project.id, {}).chats).toHaveLength(1)
  })
})

describe('message search index', () => {
  it('ranks the more relevant message first and snippets the match', () => {
    const { store, project } = seeded()
    const chat = store.createChat(project.id)
    store.commitTurn(chat.id, 'I like soup', {
      ...A,
      text: 'Soup is fine; ownership is unrelated.',
    })
    store.commitTurn(chat.id, 'ownership ownership ownership of borrowed values', {
      ...A,
      text: 'Yes.',
    })
    const hits = store.searchSiblingChats(project.id, A, 'ownership', 5)
    expect(hits[0]?.role).toBe('user')
    expect(hits[0]?.snippet).toContain('ownership')
    expect(hits).toHaveLength(2)
  })

  it('stems words and ignores punctuation in the query', () => {
    const { store, project } = seeded()
    const chat = store.createChat(project.id)
    store.commitTurn(chat.id, 'Explain lifetimes', { ...A, text: 'Scopes.' })
    expect(store.searchSiblingChats(project.id, A, 'lifetime"* (', 5)).toHaveLength(1)
    expect(store.searchSiblingChats(project.id, A, '"*', 5)).toEqual([])
  })

  it('indexes a message added after the first search', () => {
    const { store, project } = seeded()
    const chat = store.createChat(project.id)
    store.commitTurn(chat.id, 'hello', { ...A, text: 'hi' })
    expect(store.searchSiblingChats(project.id, A, 'trait', 5)).toEqual([])
    store.commitTurn(chat.id, 'what is a trait', {
      ...A,
      text: 'An interface.',
    })
    expect(store.searchSiblingChats(project.id, A, 'trait', 5)).toHaveLength(1)
  })

  it('forgets a deleted chat', () => {
    const { store, project } = seeded()
    const chat = store.createChat(project.id)
    store.commitTurn(chat.id, 'what is a trait', {
      ...A,
      text: 'An interface.',
    })
    expect(store.searchSiblingChats(project.id, A, 'trait', 5)).toHaveLength(1)
    store.deleteChat(chat.id)
    expect(store.searchSiblingChats(project.id, A, 'trait', 5)).toEqual([])
  })

  it('follows a chat moved to another Project', () => {
    const { store, project, other } = seeded()
    const chat = store.createChat(project.id)
    store.commitTurn(chat.id, 'what is a trait', {
      ...A,
      text: 'An interface.',
    })
    store.moveChat(chat.id, other.id)
    expect(store.searchSiblingChats(project.id, A, 'trait', 5)).toEqual([])
    expect(store.searchSiblingChats(other.id, A, 'trait', 5)).toHaveLength(1)
  })

  it('finds messages that existed before the index through the migration rebuild', async () => {
    const { DatabaseSync } = await import('node:sqlite')
    const { mkdtempSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const path = join(mkdtempSync(join(tmpdir(), 'moko-fts-')), 'learning.db')
    const first = createLearningStore(path)
    const project = first.createProject(PLAN)
    const chat = first.createChat(project.id)
    first.commitTurn(chat.id, 'what is a trait', {
      ...A,
      text: 'An interface.',
    })
    first.close()
    const raw = new DatabaseSync(path)
    raw.exec(
      'DROP TRIGGER message_search_insert; DROP TRIGGER message_search_delete; DROP TRIGGER message_search_update; DROP TABLE message_search; DROP TABLE chat_cards; ALTER TABLE chats DROP COLUMN thread; ALTER TABLE direction_plans DROP COLUMN threads; PRAGMA user_version = 40;',
    )
    raw.close()
    const reopened = createLearningStore(path)
    expect(reopened.searchSiblingChats(project.id, A, 'trait', 5)).toHaveLength(1)
    reopened.close()
  })
})
