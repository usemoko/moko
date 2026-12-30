import { createLearningStore } from '@moko/learning'
import { describe, expect, it } from 'vite-plus/test'

const A = { provider: 'anthropic', account: 'a', model: 'm' }
const B = { provider: 'openai', account: 'b', model: 'm' }
const PLAN = { title: 'Rust', goal: 'Learn ownership', path: [], nextStep: null }

function seeded() {
  const store = createLearningStore(':memory:')
  const project = store.createProject(PLAN)
  const chat = store.createChat(project.id)
  store.commitTurn(chat.id, 'I want to learn borrowing', { ...A, text: 'A reference.' })
  return { store, project, chat }
}

function card(
  store: ReturnType<typeof seeded>['store'],
  chatId: string,
  text = 'About borrowing.',
) {
  const source = store.chatCards.source(chatId)!
  store.chatCards.save(chatId, {
    text,
    provider: A.provider,
    account: A.account,
    coversMessageId: source.lastMessageId,
    builtAt: 1,
  })
}

describe('chat card store', () => {
  it('lists a chat as pending only once idle and only while it changed', () => {
    const { store, chat } = seeded()
    expect(store.chatCards.pending(0)).toEqual([])
    expect(store.chatCards.pending(Date.now() + 1000)).toEqual([chat.id])
    card(store, chat.id)
    expect(store.chatCards.pending(Date.now() + 1000)).toEqual([])
    store.commitTurn(chat.id, 'and lifetimes?', { ...A, text: 'Scopes.' })
    expect(store.chatCards.pending(Date.now() + 1000)).toEqual([chat.id])
    expect(store.chatCards.forChat(chat.id)?.fresh).toBe(false)
  })

  it('records provenance and names the account the chat was held with', () => {
    const { store, chat } = seeded()
    expect(store.chatCards.source(chat.id)?.builder).toEqual(A)
    card(store, chat.id)
    const stored = store.chatCards.forChat(chat.id)
    expect(stored).toMatchObject({ provider: 'anthropic', account: 'a', fresh: true })
    expect(stored?.coversMessageId).toBe(store.chatCards.source(chat.id)?.lastMessageId)
  })

  it('builds nothing for a chat held with several accounts unless sharing is on', () => {
    const { store, chat } = seeded()
    store.commitTurn(chat.id, 'and lifetimes?', { ...B, text: 'Scopes.' })
    expect(store.chatCards.source(chat.id)?.builder).toBeUndefined()
    store.chatSharing.set(true)
    expect(store.chatCards.source(chat.id)?.builder).toEqual(B)
  })

  it('deletes the card with its chat', () => {
    const { store, chat } = seeded()
    card(store, chat.id)
    store.deleteChat(chat.id)
    expect(store.chatCards.forChat(chat.id)).toBeUndefined()
  })

  it('assigns a thread label other chats use on the first card only, else unsorted', () => {
    const { store, project, chat } = seeded()
    const labelled = store.createChat(project.id)
    store.commitTurn(labelled.id, 'hello', { ...A, text: 'Hi.' })
    store.chatCards.setThread(labelled.id, 'Interviews')
    expect(store.chatCards.source(chat.id)?.threads).toEqual(['Interviews'])
    store.chatCards.save(chat.id, { ...cardFor(store, chat.id), thread: 'interviews' })
    expect(store.chatCards.threadOf(chat.id)).toBe('Interviews')
    store.chatCards.save(chat.id, { ...cardFor(store, chat.id), thread: null })
    expect(store.chatCards.threadOf(chat.id)).toBe('Interviews')

    const other = store.createChat(project.id)
    store.commitTurn(other.id, 'hello', { ...A, text: 'Hi.' })
    store.chatCards.save(other.id, { ...cardFor(store, other.id), thread: 'Invented' })
    expect(store.chatCards.threadOf(other.id)).toBeNull()
  })
})

function cardFor(store: ReturnType<typeof seeded>['store'], chatId: string) {
  return {
    text: 't',
    provider: A.provider,
    account: A.account,
    coversMessageId: store.chatCards.source(chatId)!.lastMessageId,
    builtAt: 1,
  }
}

describe('cards through the shared read path', () => {
  it('shows a card only to readers the chat is shared with', () => {
    const { store, project, chat } = seeded()
    card(store, chat.id, 'Learner wants borrowing.')
    const other = store.createChat(project.id)
    const scopeB = { ...B, excludeChatId: other.id }
    expect(store.siblingChats(project.id, scopeB).chats).toEqual([])
    expect(store.siblingChat(chat.id, scopeB)).toBeUndefined()
    expect(
      store.siblingChats(project.id, { ...A, excludeChatId: other.id }).chats[0]?.card?.text,
    ).toBe('Learner wants borrowing.')
    store.chatSharing.set(true)
    expect(store.siblingChat(chat.id, scopeB)?.card?.text).toBe('Learner wants borrowing.')
  })

  it('leaves the card off when grounded replies are omitted', () => {
    const { store, project, chat } = seeded()
    card(store, chat.id)
    expect(
      store.siblingChats(project.id, { ...A, omitGrounded: true }).chats[0]?.card,
    ).toBeUndefined()
  })
})
