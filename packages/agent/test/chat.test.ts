import { createCredentialStore } from '@moko/agent-auth'
import type { AuthCredentialStore } from '@moko/agent-auth'
import { createLearningStore } from '@moko/learning'
import type { LearningStore } from '@moko/learning'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createAgentServer } from '../src/index'
import type { AgentApp } from '../src/index'
import { createSession } from '../src/session'
import {
  assistantReply,
  CHAT_CREDENTIAL,
  createChat,
  jsonError,
  mockAnthropicApi,
  postChat,
  sseResponse,
  startChatStream,
} from './chat/helpers'
import { createTempCredentialStore, postJson, tokenResponse } from './helpers'
import type { TempCredentialStore } from './helpers'
import { expectDelta, expectDoneText, expectError, expectSseOk, readSse } from './sse'

/**
 * Seam tests: chat runs end-to-end on the stored credential and the sidecar
 * learning store. Each test seeds one account (the same write path login
 * uses), then exercises chat CRUD and POST /chat at the HTTP seam with
 * fetch stubbed — never against pi internals or store tables.
 */

let temp = undefined as TempCredentialStore | undefined
const stores: AuthCredentialStore[] = []
const learningStores: LearningStore[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  for (const learning of learningStores.splice(0)) {
    learning.close()
  }
  await temp?.cleanup(stores.splice(0))
  temp = undefined
})

// Seeds one provider account and serves it through a fresh session/app.
// Learning store defaults to the `:memory:` env pin from createTempCredentialStore.
async function appWithAccount(
  credential: typeof CHAT_CREDENTIAL = CHAT_CREDENTIAL,
): Promise<{ app: AgentApp; store: AuthCredentialStore }> {
  temp = await createTempCredentialStore()
  const store = createCredentialStore(temp.path)
  stores.push(store)
  store.upsertAuthCredential('anthropic', credential)
  return { app: createAgentServer({ session: createSession({ credentialStore: store }) }), store }
}

// File-backed learning + credential stores for restart (close/reopen handles).
async function appWithFileLearning(credential: typeof CHAT_CREDENTIAL = CHAT_CREDENTIAL): Promise<{
  app: AgentApp
  store: AuthCredentialStore
  learning: LearningStore
}> {
  temp = await createTempCredentialStore()
  const store = createCredentialStore(temp.path)
  stores.push(store)
  store.upsertAuthCredential('anthropic', credential)
  const learning = createLearningStore(temp.learningPath)
  learningStores.push(learning)
  return {
    app: createAgentServer({
      session: createSession({ credentialStore: store }),
      learningStore: learning,
    }),
    store,
    learning,
  }
}

function reopenApp(store: AuthCredentialStore, learning: LearningStore): AgentApp {
  store.close()
  learning.close()
  // Drop closed handles so afterEach does not double-close.
  const storeIdx = stores.indexOf(store)
  if (storeIdx >= 0) stores.splice(storeIdx, 1)
  const learningIdx = learningStores.indexOf(learning)
  if (learningIdx >= 0) learningStores.splice(learningIdx, 1)

  const nextStore = createCredentialStore(temp!.path)
  stores.push(nextStore)
  const nextLearning = createLearningStore(temp!.learningPath)
  learningStores.push(nextLearning)
  return createAgentServer({
    session: createSession({ credentialStore: nextStore }),
    learningStore: nextLearning,
  })
}

async function authStatus(app: AgentApp): Promise<{
  accounts: unknown[]
  reLogin: { provider: string; cause: string }[]
  selection: unknown
}> {
  const status = await app.request('http://127.0.0.1/auth/status')
  return (await status.json()) as {
    accounts: unknown[]
    reLogin: { provider: string; cause: string }[]
    selection: unknown
  }
}

interface ChatDetailBody {
  chat: { id: string; title: string; createdAt: number }
  messages: Array<
    | { role: 'user'; text: string; createdAt: number }
    | {
        role: 'assistant'
        text: string
        createdAt: number
        provider: string
        account: string
        model: string
      }
  >
}

async function readChat(
  app: AgentApp,
  chatId: string,
): Promise<{
  status: number
  body: ChatDetailBody | { error?: string }
}> {
  const response = await app.request(`http://127.0.0.1/chats/${chatId}`)
  return { status: response.status, body: (await response.json()) as ChatDetailBody }
}

async function listChats(app: AgentApp): Promise<{ chats: { id: string; title: string }[] }> {
  const response = await app.request('http://127.0.0.1/chats')
  expect(response.status).toBe(200)
  return (await response.json()) as { chats: { id: string; title: string }[] }
}

const MISSING_CHAT_ID = '00000000-0000-4000-8000-000000000099'

describe('POST /chat streaming', () => {
  it('streams text deltas then a terminal done with the full reply', async () => {
    const api = mockAnthropicApi({ messages: () => sseResponse(assistantReply('Hel', 'lo')) })
    const { app } = await appWithAccount()

    const chat = await startChatStream(app, 'Hi')
    expectSseOk(chat.response)

    await expectDelta(chat.events, 'Hel')
    await expectDelta(chat.events, 'lo')
    await expectDoneText(chat.events, 'Hello')
    const [first] = api.messages
    expect(first?.body.model).toBe('claude-fable-5')
  })

  it('assembles prior turns into outbound provider history on follow-up', async () => {
    const api = mockAnthropicApi({
      messages: (_request, index) =>
        index === 0
          ? sseResponse(assistantReply('Hello!'))
          : sseResponse(assistantReply('Fine, thanks')),
    })
    const { app } = await appWithAccount()

    const first = await startChatStream(app, 'Hi')
    await expectDelta(first.events, 'Hello!')
    await expectDoneText(first.events, 'Hello!')

    const followUp = await startChatStream(app, 'How are you?', first.chatId)
    await expectDelta(followUp.events, 'Fine, thanks')
    await expectDoneText(followUp.events, 'Fine, thanks')

    // Sidecar loads store history; pi may wrap the last user message in
    // cache-control text blocks and append a thinking-level system message.
    const outbound = api.messages[1]
    const sent = (outbound?.body.messages ?? []) as { role: string; content: unknown }[]
    expect(sent.slice(0, 3)).toMatchObject([
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: [{ type: 'text', text: 'Hello!' }] },
      { role: 'user', content: [{ type: 'text', text: 'How are you?' }] },
    ])
  })
})

describe('POST /chat transparent refresh', () => {
  it('refreshes an expired access token before the provider call', async () => {
    const api = mockAnthropicApi({
      messages: () => sseResponse(assistantReply('fresh')),
      token: () => tokenResponse('sk-ant-oat01-refreshed', 'refreshed-refresh'),
    })
    const expired = { ...CHAT_CREDENTIAL, expires: Date.now() - 1000 }
    const { app } = await appWithAccount(expired)

    const chat = await startChatStream(app, 'Hi')
    await expectDelta(chat.events, 'fresh')
    await expectDoneText(chat.events, 'fresh')

    expect(api.tokens[0]).toMatchObject({
      grant_type: 'refresh_token',
      refresh_token: 'injected-refresh',
    })
    expect(api.messages[0]?.authorization).toBe('Bearer sk-ant-oat01-refreshed')
  })

  it('surfaces a re-login state through the status endpoint when refresh fails', async () => {
    mockAnthropicApi({
      messages: () => sseResponse(assistantReply('unreachable')),
      token: () =>
        Response.json(
          { error: 'invalid_grant', error_description: 'Refresh token expired' },
          { status: 400 },
        ),
    })
    const expired = { ...CHAT_CREDENTIAL, expires: Date.now() - 1000 }
    const { app } = await appWithAccount(expired)

    const chat = await postChat(app, 'Hi')
    expect(chat.status).toBe(401)

    const body = await authStatus(app)
    expect(body.accounts).toEqual([])
    expect(body.reLogin).toHaveLength(1)
    expect(body.reLogin[0]?.provider).toBe('anthropic')
    expect(body.reLogin[0]?.cause).toBe('oauth_refresh_failed')
  })
})

describe('POST /chat 401 refresh and retry', () => {
  it('refreshes the credential, retries once, and persists the rotation', async () => {
    const api = mockAnthropicApi({
      messages: (_request, index) =>
        index === 0
          ? jsonError(401, 'authentication_error', 'invalid bearer token')
          : sseResponse(assistantReply('Back again')),
      token: () => tokenResponse('sk-ant-oat01-rotated', 'rotated-refresh'),
    })
    const { app, store } = await appWithAccount()

    const chat = await startChatStream(app, 'Hi')
    await expectDelta(chat.events, 'Back again')
    await expectDoneText(chat.events, 'Back again')

    expect(api.messages).toHaveLength(2)
    const [row] = store.listAuthCredentials('anthropic')
    expect(row?.credential).toMatchObject({
      type: 'oauth',
      access: 'sk-ant-oat01-rotated',
      refresh: 'rotated-refresh',
    })
  })

  it('sends the rotated access token on the retried request', async () => {
    const api = mockAnthropicApi({
      messages: (_request, index) =>
        index === 0
          ? jsonError(401, 'authentication_error', 'invalid bearer token')
          : sseResponse(assistantReply('ok')),
      token: () => tokenResponse('sk-ant-oat01-rotated', 'rotated-refresh'),
    })
    const { app } = await appWithAccount()

    const chat = await startChatStream(app, 'Hi')
    await expectDelta(chat.events, 'ok')
    await expectDoneText(chat.events, 'ok')
    expect(api.tokens[0]?.grant_type).toBe('refresh_token')
    expect(api.messages[1]?.authorization).toBe('Bearer sk-ant-oat01-rotated')
  })
})

describe('POST /chat account isolation', () => {
  it('uses the prepared account after another account prepares a turn', async () => {
    const api = mockAnthropicApi({ messages: () => sseResponse(assistantReply('ok')) })
    temp = await createTempCredentialStore()
    const store = createCredentialStore(temp.path)
    stores.push(store)
    store.upsertAuthCredential('anthropic', {
      ...CHAT_CREDENTIAL,
      email: 'a@example.com',
      access: 'sk-ant-oat01-account-a',
    })
    store.upsertAuthCredential('anthropic', {
      ...CHAT_CREDENTIAL,
      email: 'b@example.com',
      access: 'sk-ant-oat01-account-b',
    })
    const session = createSession({ credentialStore: store })
    const app = createAgentServer({ session })
    const model = 'claude-haiku-4-5'
    const accountA = 'email:a@example.com'
    const accountB = 'email:b@example.com'
    expect(
      (await postJson(app, '/auth/selection', { provider: 'anthropic', account: accountA, model }))
        .status,
    ).toBe(204)
    const chatA = await createChat(app)
    const chatB = await createChat(app)
    const prepare = session.prepareTurn.bind(session)
    const intercepted = vi.spyOn(session, 'prepareTurn').mockImplementation(async () => {
      const prepared = await prepare()
      intercepted.mockRestore()
      expect(
        (
          await postJson(app, '/auth/selection', {
            provider: 'anthropic',
            account: accountB,
            model,
          })
        ).status,
      ).toBe(204)
      const other = await startChatStream(app, 'account B', chatB.id)
      await expectDelta(other.events, 'ok')
      const done = await expectDoneText(other.events, 'ok')
      expect(done.account).toBe(accountB)
      return prepared
    })

    try {
      const first = await startChatStream(app, 'account A', chatA.id)
      await expectDelta(first.events, 'ok')
      const done = await expectDoneText(first.events, 'ok')
      expect(done.account).toBe(accountA)
      expect(api.messages.map((request) => request.authorization)).toEqual([
        'Bearer sk-ant-oat01-account-b',
        'Bearer sk-ant-oat01-account-a',
      ])
    } finally {
      intercepted.mockRestore()
    }
  })
})

describe('POST /chat request validation', () => {
  it('returns a 401 JSON error when no provider account is stored', async () => {
    mockAnthropicApi({ messages: () => sseResponse(assistantReply('unreachable')) })
    const { app } = await appWithAccount()
    await postJson(app, '/auth/logout', { provider: 'anthropic' })

    const response = await postChat(app, 'Hi')
    expect(response.status).toBe(401)
    const body = (await response.json()) as { error?: string }
    expect(body.error).toContain('sign in')
  })

  it('returns 404 when the chat id is unknown', async () => {
    mockAnthropicApi({ messages: () => sseResponse(assistantReply('unreachable')) })
    const { app } = await appWithAccount()

    const response = await postChat(app, 'Hi', MISSING_CHAT_ID)
    expect(response.status).toBe(404)
  })

  it('rejects malformed chat payloads with 400', async () => {
    const { app } = await appWithAccount()
    const empty = await postJson(app, '/chat', {})
    expect(empty.status).toBe(400)
    const legacyHistory = await postJson(app, '/chat', {
      messages: [{ role: 'user', content: 'Hi' }],
    })
    expect(legacyHistory.status).toBe(400)
    const blankText = await postJson(app, '/chat', {
      chatId: MISSING_CHAT_ID,
      text: '   ',
    })
    expect(blankText.status).toBe(400)
  })
})

describe('POST /chat upstream errors', () => {
  it('emits a terminal error event when Anthropic fails mid-request', async () => {
    mockAnthropicApi({ messages: () => jsonError(500, 'api_error', 'upstream exploded') })
    const { app } = await appWithAccount()

    const chat = await startChatStream(app, 'Hi')
    expectSseOk(chat.response)
    await expectError(chat.events, 'upstream exploded')
  })

  it('does not commit a failed turn into the learning store', async () => {
    mockAnthropicApi({ messages: () => jsonError(500, 'api_error', 'upstream exploded') })
    const { app } = await appWithAccount()

    const chat = await startChatStream(app, 'Hi')
    await expectError(chat.events, 'upstream exploded')

    const detail = await readChat(app, chat.chatId)
    expect(detail.status).toBe(200)
    expect((detail.body as ChatDetailBody).messages).toEqual([])
  })
})

describe('POST /chat concurrency and delete-during-turn', () => {
  it('rejects a second concurrent turn on the same chat with 409', async () => {
    // Hold OAuth prepareTurn (expired seed + deferred refresh) so the race
    // sits before the provider messages call — the original inflight TOCTOU.
    const { promise: heldRefresh, resolve: releaseRefresh } = Promise.withResolvers<Response>()
    const api = mockAnthropicApi({
      messages: () => sseResponse(assistantReply('ok')),
      token: () => heldRefresh,
    })
    const expired = { ...CHAT_CREDENTIAL, expires: Date.now() - 1000 }
    const { app } = await appWithAccount(expired)
    const { id: chatId } = await createChat(app)

    const firstPromise = startChatStream(app, 'first', chatId)
    try {
      await vi.waitFor(() => {
        expect(api.tokens).toHaveLength(1)
      })

      const second = await postChat(app, 'second', chatId)
      expect(second.status).toBe(409)
      expect(api.tokens).toHaveLength(1)
      expect(api.messages).toHaveLength(0)
    } finally {
      // Always release so a failed assertion cannot hang the suite.
      releaseRefresh(tokenResponse('sk-ant-oat01-refreshed', 'refreshed-refresh'))
    }

    const first = await firstPromise
    expectSseOk(first.response)
    await expectDelta(first.events, 'ok')
    await expectDoneText(first.events, 'ok')
  })

  it('cancels the provider on disconnect and releases the chat without saving the turn', async () => {
    const api = mockAnthropicApi({
      messages: (request, index) => {
        if (index !== 0) return sseResponse(assistantReply('recovered'))
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              const abort = () => controller.error(new DOMException('Aborted', 'AbortError'))
              if (request.signal?.aborted) abort()
              else request.signal?.addEventListener('abort', abort, { once: true })
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        )
      },
    })
    const { app } = await appWithAccount()
    const { id } = await createChat(app)
    const first = await startChatStream(app, 'cancelled', id)
    expectSseOk(first.response)
    await vi.waitFor(() => expect(api.messages).toHaveLength(1))
    await first.response.body!.cancel()
    await vi.waitFor(() => expect(api.messages[0]?.signal?.aborted).toBe(true))

    const next = await vi.waitFor(async () => {
      const response = await postChat(app, 'second', id)
      expect(response.status).toBe(200)
      return response
    })
    const events = readSse(next.body!)
    await expectDelta(events, 'recovered')
    await expectDoneText(events, 'recovered')
    const detail = await readChat(app, id)
    expect((detail.body as ChatDetailBody).messages).toEqual([
      expect.objectContaining({ role: 'user', text: 'second' }),
      expect.objectContaining({ role: 'assistant', text: 'recovered' }),
    ])
  })

  it('emits a terminal error when the chat is deleted before commit', async () => {
    const { promise: held, resolve: release } = Promise.withResolvers<Response>()
    const api = mockAnthropicApi({ messages: () => held })
    const { app } = await appWithAccount()
    const { id: chatId } = await createChat(app)

    const streamPromise = startChatStream(app, 'Hi', chatId)
    try {
      await vi.waitFor(() => {
        expect(api.messages).toHaveLength(1)
      })

      const deleted = await app.request(`http://127.0.0.1/chats/${chatId}`, { method: 'DELETE' })
      expect(deleted.status).toBe(204)
    } finally {
      release(sseResponse(assistantReply('too late')))
    }

    const stream = await streamPromise
    expectSseOk(stream.response)
    // Deltas already in flight may arrive; the terminal frame is error, not done.
    await expectDelta(stream.events, 'too late')
    await expectError(stream.events, 'Chat was deleted before the reply could be saved.')

    expect((await listChats(app)).chats).toEqual([])
    expect((await readChat(app, chatId)).status).toBe(404)
  })
})

describe('learning store persistence', () => {
  it('commits user+assistant with attribution and timestamps before done', async () => {
    mockAnthropicApi({ messages: () => sseResponse(assistantReply('Hello')) })
    const { app } = await appWithAccount()
    const before = Date.now()

    const chat = await startChatStream(app, 'Hi')
    await expectDelta(chat.events, 'Hello')
    const done = await expectDoneText(chat.events, 'Hello')
    expect(done).toMatchObject({
      text: 'Hello',
      provider: 'anthropic',
      account: 'oauth',
      model: 'claude-fable-5',
    })

    const detail = await readChat(app, chat.chatId)
    expect(detail.status).toBe(200)
    const body = detail.body as ChatDetailBody
    expect(body.messages).toHaveLength(2)
    const [user, assistant] = body.messages
    expect(user).toMatchObject({ role: 'user', text: 'Hi' })
    expect(assistant).toMatchObject({
      role: 'assistant',
      text: 'Hello',
      provider: 'anthropic',
      account: 'oauth',
      model: 'claude-fable-5',
    })
    expect(typeof user?.createdAt).toBe('number')
    expect(typeof assistant?.createdAt).toBe('number')
    expect(user!.createdAt).toBeGreaterThanOrEqual(before)
    expect(assistant!.createdAt).toBeGreaterThanOrEqual(user!.createdAt)
  })

  it('survives a sidecar restart over the same file-backed stores', async () => {
    mockAnthropicApi({ messages: () => sseResponse(assistantReply('persisted')) })
    const { app, store, learning } = await appWithFileLearning()

    const chat = await startChatStream(app, 'Remember me')
    await expectDelta(chat.events, 'persisted')
    await expectDoneText(chat.events, 'persisted')

    const restarted = reopenApp(store, learning)
    const listed = await listChats(restarted)
    expect(listed.chats.map((row) => row.id)).toContain(chat.chatId)

    const detail = await readChat(restarted, chat.chatId)
    expect(detail.status).toBe(200)
    const body = detail.body as ChatDetailBody
    expect(body.messages).toEqual([
      expect.objectContaining({ role: 'user', text: 'Remember me' }),
      expect.objectContaining({
        role: 'assistant',
        text: 'persisted',
        provider: 'anthropic',
        model: 'claude-fable-5',
      }),
    ])
  })

  it('deletes a chat and cascades messages; deleted id stays gone', async () => {
    mockAnthropicApi({ messages: () => sseResponse(assistantReply('bye')) })
    const { app } = await appWithAccount()

    const chat = await startChatStream(app, 'Hi')
    await expectDelta(chat.events, 'bye')
    await expectDoneText(chat.events, 'bye')

    const deleted = await app.request(`http://127.0.0.1/chats/${chat.chatId}`, {
      method: 'DELETE',
    })
    expect(deleted.status).toBe(204)

    expect((await listChats(app)).chats).toEqual([])
    expect((await readChat(app, chat.chatId)).status).toBe(404)

    const again = await postChat(app, 'Hi again', chat.chatId)
    expect(again.status).toBe(404)

    const missingDelete = await app.request(`http://127.0.0.1/chats/${MISSING_CHAT_ID}`, {
      method: 'DELETE',
    })
    expect(missingDelete.status).toBe(404)
  })
})
