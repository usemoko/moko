import { createCredentialStore } from '@moko/agent-auth'
import type { AuthCredentialStore } from '@moko/agent-auth'
import { createLearningStore } from '@moko/learning'
import type { LearningStore } from '@moko/learning'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createAgentServer } from '../src/index'
import { createSession } from '../src/session'
import { assistantReply, CHAT_CREDENTIAL, mockAnthropicApi, sseResponse } from './chat/helpers'
import { createTempCredentialStore } from './helpers'
import type { TempCredentialStore } from './helpers'
import { readSse } from './sse'

let temp = undefined as TempCredentialStore | undefined
const stores: AuthCredentialStore[] = []
const learningStores: LearningStore[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  for (const learning of learningStores.splice(0)) learning.close()
  await temp?.cleanup(stores.splice(0))
  temp = undefined
})

const PLAN = { title: 'Rust', goal: 'Learn ownership', path: [], nextStep: null }

async function setup() {
  temp = await createTempCredentialStore()
  const store = createCredentialStore(temp.path)
  stores.push(store)
  store.upsertAuthCredential('anthropic', CHAT_CREDENTIAL)
  const learning = createLearningStore(temp.learningPath)
  learningStores.push(learning)
  const app = createAgentServer({
    session: createSession({ credentialStore: store }),
    learningStore: learning,
  })
  const project = learning.createProject(PLAN)
  const chat = learning.createChat(project.id)
  return { app, learning, project, chat }
}

async function turn(app: Awaited<ReturnType<typeof setup>>['app'], chatId: string, text: string) {
  const response = await app.request('http://127.0.0.1/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chatId, text }),
  })
  for await (const event of readSse(response.body as ReadableStream<Uint8Array>)) void event
}

function systemText(body: Record<string, unknown>): string {
  const system = body.system
  if (typeof system === 'string') return system
  return (system as { text: string }[]).map((block) => block.text).join('\n')
}

function messageTexts(message: { content: unknown }): string[] {
  if (typeof message.content === 'string') return [message.content]
  return (message.content as { type: string; text?: string }[]).flatMap((block) =>
    block.type === 'text' ? [block.text ?? ''] : [],
  )
}

describe('prompt layout for caching', () => {
  it('keeps the system prompt byte-identical while the per-turn state moves to the last user turn', async () => {
    const { app, learning, project, chat } = await setup()
    const calls = mockAnthropicApi({
      messages: () => sseResponse(assistantReply('ok')),
    })
    const first = learning.createChat(project.id)
    learning.commitTurn(first.id, 'What is a borrow?', {
      provider: 'anthropic',
      account: 'oauth',
      model: 'm',
      text: 'A reference.',
    })

    await turn(app, chat.id, 'hello')
    const second = learning.createChat(project.id)
    learning.commitTurn(second.id, 'Explain slicing tzxq', {
      provider: 'anthropic',
      account: 'oauth',
      model: 'm',
      text: 'A view.',
    })
    await turn(app, chat.id, 'again')

    const [one, two] = calls.messages.map((call) => call.body)
    expect(systemText(one!)).toBe(systemText(two!))
    expect(systemText(one!)).not.toContain('Other chats in this Project')
    expect(systemText(two!)).not.toContain('tzxq')

    const messages = (two!.messages as { role: string; content: unknown }[]).filter(
      (message) => message.role === 'user',
    )
    const last = messageTexts(messages[messages.length - 1]!).join('\n')
    expect(last).toContain('again')
    expect(last).toContain('Other chats in this Project')
    expect(last).toContain('tzxq')
    for (const earlier of messages.slice(0, -1)) {
      expect(messageTexts(earlier).join('\n')).not.toContain('Other chats in this Project')
    }
  })

  it('puts the cache breakpoint on the learner text, not on the tail', async () => {
    const { app, chat } = await setup()
    const calls = mockAnthropicApi({ messages: () => sseResponse(assistantReply('ok')) })
    await turn(app, chat.id, 'hello')
    const messages = calls.messages[0]!.body.messages as { role: string; content: unknown }[]
    const content = messages.at(-1)!.content as { text: string; cache_control?: unknown }[]
    expect(content[0]).toMatchObject({ text: 'hello', cache_control: { type: 'ephemeral' } })
    expect(content.at(-1)!.text).toContain('Moko turn context')
    expect(content.at(-1)).not.toHaveProperty('cache_control')
    const marked = JSON.stringify(calls.messages[0]!.body).split('cache_control').length - 1
    expect(marked).toBeLessThanOrEqual(4)
  })

  it('does not store the per-turn tail in the chat history', async () => {
    const { app, learning, project, chat } = await setup()
    mockAnthropicApi({ messages: () => sseResponse(assistantReply('ok')) })
    learning.commitTurn(learning.createChat(project.id).id, 'q', {
      provider: 'anthropic',
      account: 'oauth',
      model: 'm',
      text: 'a',
    })
    await turn(app, chat.id, 'hello')
    const stored = learning.readChat(chat.id)
    expect(JSON.stringify(stored)).not.toContain('Other chats in this Project')
  })
})

describe('usage log', () => {
  it('logs input, cache and output tokens per provider call', async () => {
    const { app, chat } = await setup()
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    mockAnthropicApi({
      messages: () =>
        sseResponse(
          assistantReply('ok').replace(
            '"usage":{"input_tokens":8,"output_tokens":0}',
            '"usage":{"input_tokens":8,"output_tokens":0,"cache_read_input_tokens":120,"cache_creation_input_tokens":30}',
          ),
        ),
    })
    await turn(app, chat.id, 'hello')
    const line = info.mock.calls.map((call) => String(call[0])).find((l) => l.includes('usage'))
    expect(line).toBeDefined()
    const logged = JSON.parse(line!.slice(line!.indexOf('{'))) as Record<string, unknown>
    expect(logged).toMatchObject({
      chatId: chat.id,
      provider: 'anthropic',
      turn: 1,
      input: 8,
      cacheRead: 120,
      cacheWrite: 30,
    })
    expect(logged.output).toEqual(expect.any(Number))
  })
})
