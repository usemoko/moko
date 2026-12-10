import { createLearningStore } from '@moko/learning'
import { describe, expect, it } from 'vite-plus/test'

import { prepareProjectChatContext } from '../src/routes/chat/project-chat-tools'

const REPLY = { provider: 'anthropic', account: 'a', model: 'm' }
const PLAN = { title: 'Rust', goal: 'Learn ownership', path: [], nextStep: null }

function textOf(result: { content: { type: string; text?: string }[] }): string {
  return result.content.map((part) => part.text ?? '').join('')
}

describe('project chat context', () => {
  it('searches and reads only sibling chats in the same Project', async () => {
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
    store.commitTurn(outside.id, 'lifetime of orchids', { ...REPLY, text: 'Years.' })

    const context = prepareProjectChatContext(store, current, {
      omitGrounded: false,
      newChat: true,
      ...REPLY,
    })
    expect(context?.guidance).toContain(sibling.id)
    expect(context?.guidance).not.toContain(outside.id)
    const [search, read] = context!.tools
    const found = textOf(await search!.execute('s', { query: 'lifetime' }))
    expect(found).toContain(sibling.id)
    expect(found).not.toContain('orchids')
    expect(textOf(await read!.execute('r', { chatId: sibling.id }))).toContain('It names a scope.')
    expect(await read!.execute('r', { chatId: outside.id })).toMatchObject({ isError: true })
  })

  it('offers nothing to a Standalone chat or a Project with no other conversations', () => {
    const store = createLearningStore(':memory:')
    const project = store.createProject(PLAN)
    store.createChat(project.id)
    const chat = store.createChat(project.id)
    expect(
      prepareProjectChatContext(store, chat, { omitGrounded: false, newChat: true, ...REPLY }),
    ).toBeUndefined()
    expect(
      prepareProjectChatContext(store, store.createChat(), {
        omitGrounded: false,
        newChat: true,
        ...REPLY,
      }),
    ).toBeUndefined()
  })

  it('hides chats held with another account until sharing is allowed for this one', async () => {
    const store = createLearningStore(':memory:')
    const project = store.createProject(PLAN)
    const elsewhere = store.createChat(project.id)
    store.commitTurn(elsewhere.id, 'What is a lifetime?', {
      provider: 'openai',
      account: 'b',
      model: 'm',
      text: 'A scope.',
    })
    const current = store.createChat(project.id)
    const options = { omitGrounded: false, newChat: false, ...REPLY }

    const hidden = prepareProjectChatContext(store, current, options)
    expect(hidden?.tools).toEqual([])
    expect(hidden?.guidance).not.toContain(elsewhere.id)
    expect(hidden?.guidance).toContain('1 more chat is in this Project')

    store.chatSharing.set(REPLY.provider, REPLY.account, true)
    const shared = prepareProjectChatContext(store, current, options)
    expect(shared?.guidance).toContain(elsewhere.id)
    expect(shared?.guidance).not.toContain('more chat')
  })
})
