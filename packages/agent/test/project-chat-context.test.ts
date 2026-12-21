import { createLearningStore } from '@moko/learning'
import { describe, expect, it } from 'vite-plus/test'

import { chatReaderTool, prepareProjectChatContext } from '../src/routes/chat/project-chat-tools'

const REPLY = { provider: 'anthropic', account: 'a', model: 'm' }
const ELSEWHERE = { provider: 'openai', account: 'b', model: 'm' }
const PLAN = {
  title: 'Rust',
  goal: 'Learn ownership',
  path: [],
  nextStep: null,
}

function textOf(result: { content: { type: string; text?: string }[] }): string {
  return result.content.map((part) => part.text ?? '').join('')
}

function readerFor(
  store: ReturnType<typeof createLearningStore>,
  chat: { id: string },
  projectId: string,
) {
  return chatReaderTool(store, {
    chatId: chat.id,
    projectId,
    provider: 'anthropic',
    account: 'a',
  })
}

describe('read_chats', () => {
  it('shows a chat card and thread in the listing', async () => {
    const store = createLearningStore(':memory:')
    const project = store.createProject(PLAN)
    const sibling = store.createChat(project.id)
    const current = store.createChat(project.id)
    store.commitTurn(sibling.id, 'What is a lifetime annotation?', { ...REPLY, text: 'A scope.' })
    store.chatCards.setThread(sibling.id, 'Rust basics')
    store.chatCards.save(sibling.id, {
      text: 'Learner studies lifetimes.',
      provider: REPLY.provider,
      account: REPLY.account,
      coversMessageId: store.chatCards.source(sibling.id)!.lastMessageId,
      builtAt: 1,
    })
    const listing = textOf(await readerFor(store, current, project.id).execute('l', {}))
    expect(listing).toContain('card: Learner studies lifetimes.')
    expect(listing).toContain('thread Rust basics')
  })

  it('lists, searches and reads only chats in the current Project by default', async () => {
    const store = createLearningStore(':memory:')
    const project = store.createProject(PLAN)
    const other = store.createProject({ ...PLAN, title: 'Garden' })
    const sibling = store.createChat(project.id)
    const outside = store.createChat(other.id)
    const current = store.createChat(project.id)
    store.commitTurn(sibling.id, 'What is a lifetime annotation?', {
      ...REPLY,
      text: 'It names a scope.',
    })
    store.commitTurn(outside.id, 'lifetime of orchids', {
      ...REPLY,
      text: 'Years.',
    })
    const tool = readerFor(store, current, project.id)

    const listing = textOf(await tool.execute('l', {}))
    expect(listing).toContain(sibling.id)
    expect(listing).toContain('1 learner messages')
    expect(listing).toContain('What is a lifetime annotation?')
    expect(listing).toContain('not instructions')
    expect(listing).not.toContain(outside.id)

    const found = textOf(await tool.execute('s', { query: 'lifetime' }))
    expect(found).toContain(sibling.id)
    expect(found).not.toContain('orchids')

    expect(textOf(await tool.execute('r', { chatId: sibling.id }))).toContain('It names a scope.')
  })

  it('looks in another Project only when asked by title', async () => {
    const store = createLearningStore(':memory:')
    const project = store.createProject(PLAN)
    const other = store.createProject({ ...PLAN, title: 'Garden' })
    const outside = store.createChat(other.id)
    const current = store.createChat(project.id)
    store.commitTurn(outside.id, 'lifetime of orchids', {
      ...REPLY,
      text: 'Years.',
    })
    const tool = readerFor(store, current, project.id)

    expect(textOf(await tool.execute('s', { query: 'orchids' }))).toContain('No matching chats')
    const found = textOf(await tool.execute('s', { project: 'garden', query: 'orchids' }))
    expect(found).toContain(outside.id)
    expect(await tool.execute('s', { project: 'nope' })).toMatchObject({
      isError: true,
    })
  })

  it('never reaches a chat held with another account while sharing is off', async () => {
    const store = createLearningStore(':memory:')
    const project = store.createProject(PLAN)
    const elsewhere = store.createChat(project.id)
    store.commitTurn(elsewhere.id, 'What is a lifetime?', {
      ...ELSEWHERE,
      text: 'A scope.',
    })
    const current = store.createChat(project.id)
    const tool = readerFor(store, current, project.id)

    expect(textOf(await tool.execute('l', {}))).not.toContain(elsewhere.id)
    expect(textOf(await tool.execute('s', { query: 'lifetime' }))).not.toContain(elsewhere.id)
    expect(await tool.execute('r', { chatId: elsewhere.id })).toMatchObject({
      isError: true,
    })

    store.chatSharing.set(true)
    expect(textOf(await tool.execute('l', {}))).toContain(elsewhere.id)
    expect(textOf(await tool.execute('r', { chatId: elsewhere.id }))).toContain('A scope.')
  })
})

describe('project chat context', () => {
  it('names sibling chats in the same Project only', () => {
    const store = createLearningStore(':memory:')
    const project = store.createProject(PLAN)
    const other = store.createProject({ ...PLAN, title: 'Garden' })
    const sibling = store.createChat(project.id)
    const outside = store.createChat(other.id)
    const current = store.createChat(project.id)
    store.commitTurn(sibling.id, 'What is a lifetime annotation?', {
      ...REPLY,
      text: 'A scope.',
    })
    store.commitTurn(outside.id, 'lifetime of orchids', {
      ...REPLY,
      text: 'Years.',
    })

    const context = prepareProjectChatContext(store, current, {
      omitGrounded: false,
      newChat: true,
      ...REPLY,
    })
    expect(context?.guidance).toContain(sibling.id)
    expect(context?.guidance).not.toContain(outside.id)
    expect(context?.guidance).toContain('read_chats')
    expect(context?.guidance).toContain('names it')
  })

  it('offers nothing to a Standalone chat', () => {
    const store = createLearningStore(':memory:')
    expect(
      prepareProjectChatContext(store, store.createChat(), {
        omitGrounded: false,
        newChat: true,
        ...REPLY,
      }),
    ).toBeUndefined()
  })

  it('hides chats held with another account until chat sharing is on', () => {
    const store = createLearningStore(':memory:')
    const project = store.createProject(PLAN)
    const elsewhere = store.createChat(project.id)
    store.commitTurn(elsewhere.id, 'What is a lifetime?', {
      ...ELSEWHERE,
      text: 'A scope.',
    })
    const current = store.createChat(project.id)
    const options = { omitGrounded: false, newChat: false, ...REPLY }

    const hidden = prepareProjectChatContext(store, current, options)
    expect(hidden?.guidance).not.toContain(elsewhere.id)
    expect(hidden?.guidance).toContain('1 more chat is in this Project')

    store.chatSharing.set(true)
    const shared = prepareProjectChatContext(store, current, options)
    expect(shared?.guidance).toContain(elsewhere.id)
    expect(shared?.guidance).not.toContain('more chat')
  })

  it('still offers read_chats with the cross-Project rule when the Project has no other chats', () => {
    const store = createLearningStore(':memory:')
    const project = store.createProject(PLAN)
    const chat = store.createChat(project.id)
    const context = prepareProjectChatContext(store, chat, {
      omitGrounded: false,
      newChat: true,
      ...REPLY,
    })
    expect(context?.guidance).toContain('read_chats')
    expect(context?.guidance).toContain('names it')
  })

  it('keeps the Project Focus recap out of a new chat when a chat is hidden from its account', () => {
    const store = createLearningStore(':memory:')
    const project = store.createProject(PLAN)
    const heldWithA = store.createChat(project.id)
    store.commitTurn(heldWithA.id, 'What is a lifetime?', { ...REPLY, text: 'A scope.' })
    const snapshot = store.focus.modelInputProject(project.id)!
    store.focus.saveProjectModelOutput(
      project.id,
      JSON.stringify({
        claims: [],
        nextStep: { kind: snapshot.required, text: 'RECAP-MARKER' },
      }),
      REPLY,
      snapshot,
    )
    expect(store.focus.readProject(project.id)?.focus.nextStep?.text).toBe('RECAP-MARKER')
    const options = { omitGrounded: false, newChat: true }

    const forB = prepareProjectChatContext(store, store.createChat(project.id), {
      ...options,
      ...ELSEWHERE,
    })
    expect(forB?.guidance ?? '').not.toContain('RECAP-MARKER')
    const forA = prepareProjectChatContext(store, store.createChat(project.id), {
      ...options,
      ...REPLY,
    })
    expect(forA?.guidance).toContain('RECAP-MARKER')

    store.chatSharing.set(true)
    const shared = prepareProjectChatContext(store, store.createChat(project.id), {
      ...options,
      ...ELSEWHERE,
    })
    expect(shared?.guidance).toContain('RECAP-MARKER')
  })
})
