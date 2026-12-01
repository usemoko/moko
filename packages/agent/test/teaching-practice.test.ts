import { createCredentialStore } from '@moko/agent-auth'
import type { AuthCredentialStore } from '@moko/agent-auth'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createAgentServer } from '../src/index'
import type { AgentApp } from '../src/index'
import { createSession } from '../src/session'
import {
  assistantReply,
  CHAT_CREDENTIAL,
  createChat,
  mockAnthropicApi,
  sseResponse,
  type AnthropicCalls,
  type MessagesRequest,
} from './chat/helpers'
import { createTempCredentialStore } from './helpers'
import type { TempCredentialStore } from './helpers'
import { expectDelta, expectDoneText, expectSseOk, readSse } from './sse'
import type { SseEvent } from './sse'

/**
 * Seam tests for teaching (#86) and standalone practice (#87): in-process
 * sidecar + stubbed provider fetch. Asserts per-mode tools, practice gate,
 * state transitions, and feedback binding — not prompt golden strings.
 */

let temp = undefined as TempCredentialStore | undefined
const stores: AuthCredentialStore[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  await temp?.cleanup(stores.splice(0))
  temp = undefined
})

async function appWithAccount(): Promise<AgentApp> {
  temp = await createTempCredentialStore()
  const store = createCredentialStore(temp.path)
  stores.push(store)
  store.upsertAuthCredential('anthropic', CHAT_CREDENTIAL)
  return createAgentServer({ session: createSession({ credentialStore: store }) })
}

function frame(name: string, data: Record<string, unknown>): string {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`
}

/** Anthropic SSE with tool_use blocks (optional leading text). */
function toolUseReply(
  tools: { name: string; input: Record<string, unknown>; id?: string }[],
  preText?: string,
): string {
  const parts = [
    frame('message_start', {
      type: 'message_start',
      message: {
        id: 'msg_tool',
        type: 'message',
        role: 'assistant',
        model: 'claude-sonnet-5-5',
        content: [],
        usage: { input_tokens: 8, output_tokens: 0 },
      },
    }),
  ]
  let index = 0
  if (preText !== undefined) {
    parts.push(
      frame('content_block_start', {
        type: 'content_block_start',
        index,
        content_block: { type: 'text', text: '' },
      }),
      frame('content_block_delta', {
        type: 'content_block_delta',
        index,
        delta: { type: 'text_delta', text: preText },
      }),
      frame('content_block_stop', { type: 'content_block_stop', index }),
    )
    index += 1
  }
  for (const [i, tool] of tools.entries()) {
    const id = tool.id ?? `toolu_test_${i + 1}`
    parts.push(
      frame('content_block_start', {
        type: 'content_block_start',
        index,
        content_block: { type: 'tool_use', id, name: tool.name, input: {} },
      }),
      frame('content_block_delta', {
        type: 'content_block_delta',
        index,
        delta: { type: 'input_json_delta', partial_json: JSON.stringify(tool.input) },
      }),
      frame('content_block_stop', { type: 'content_block_stop', index }),
    )
    index += 1
  }
  parts.push(
    frame('message_delta', {
      type: 'message_delta',
      delta: { stop_reason: 'tool_use' },
      usage: { output_tokens: 4 },
    }),
    frame('message_stop', { type: 'message_stop' }),
  )
  return parts.join('')
}

function oneTool(name: string, input: Record<string, unknown>, preText?: string): string {
  return toolUseReply([{ name, input }], preText)
}

/** System field only — empty when absent (never stringify the whole body). */
function systemBlob(request: MessagesRequest): string {
  const system = request.body.system
  if (typeof system === 'string') return system
  if (!Array.isArray(system)) return ''
  return system
    .map((block) => {
      if (typeof block === 'string') return block
      if (block && typeof block === 'object' && 'text' in block) return String(block.text)
      return ''
    })
    .join('\n')
}

function toolNames(request: MessagesRequest): string[] {
  const tools = request.body.tools
  if (!Array.isArray(tools)) return []
  return tools
    .map((tool) => (tool && typeof tool === 'object' && 'name' in tool ? String(tool.name) : ''))
    .filter(Boolean)
}

/** Model-facing learning tools only (drop Anthropic OAuth's inert pi deferred placeholder). */
function learningTools(request: MessagesRequest): string[] {
  return toolNames(request).filter((name) => name !== '__pi_deferred_placeholder__')
}

function expectNoDesktopTools(names: string[]): void {
  for (const forbidden of [
    'bash',
    'read',
    'write',
    'edit',
    'grep',
    'browser',
    'shell',
    'computer',
  ]) {
    expect(names.some((n) => n.toLowerCase().includes(forbidden))).toBe(false)
  }
}

function bodyHas(request: MessagesRequest, needle: string): boolean {
  return JSON.stringify(request.body).includes(needle)
}

async function postChat(
  app: AgentApp,
  body: Record<string, unknown>,
): Promise<{ response: Response; events: AsyncGenerator<SseEvent> }> {
  const response = await app.request('http://127.0.0.1/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { response, events: readSse(response.body as ReadableStream<Uint8Array>) }
}

async function getPractice(app: AgentApp, chatId: string) {
  const response = await app.request(`http://127.0.0.1/chats/${chatId}/practice`)
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

async function postPractice(
  app: AgentApp,
  chatId: string,
  problemId: string,
  body: Record<string, unknown>,
) {
  const response = await app.request(`http://127.0.0.1/chats/${chatId}/practice/${problemId}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

async function chatDetail(app: AgentApp, chatId: string) {
  const response = await app.request(`http://127.0.0.1/chats/${chatId}`)
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

async function drainStream(events: AsyncGenerator<SseEvent>): Promise<{
  practice?: Record<string, unknown>
  done?: Record<string, unknown>
  error?: string
  names: string[]
}> {
  const names: string[] = []
  let practice: Record<string, unknown> | undefined
  let done: Record<string, unknown> | undefined
  let error: string | undefined
  for (;;) {
    const next = await events.next()
    if (next.done) break
    names.push(next.value.event)
    if (next.value.event === 'practice') {
      practice = JSON.parse(next.value.data) as Record<string, unknown>
    } else if (next.value.event === 'done') {
      done = JSON.parse(next.value.data) as Record<string, unknown>
      break
    } else if (next.value.event === 'error') {
      error = next.value.data
      break
    }
  }
  return { practice, done, error, names }
}

const SOLUTION = 'prepared-solution-must-stay-hidden'
const STATEMENT = 'What is 2+2?'
const RESPONSE = 'I think the answer is 4 because 2+2.'

async function openProblem(
  app: AgentApp,
  api: AnthropicCalls,
  chatId: string,
  via: 'action' | 'phrase' = 'action',
): Promise<string> {
  const turn =
    via === 'action'
      ? await postChat(app, { chatId, action: 'practice' })
      : await postChat(app, { chatId, text: 'Give me a problem' })
  expectSseOk(turn.response)
  const drained = await drainStream(turn.events)
  expect(drained.practice).toMatchObject({ statement: STATEMENT })
  expect(drained.practice).not.toHaveProperty('solution')
  expect(JSON.stringify(drained.practice)).not.toContain(SOLUTION)
  expect(drained.names).not.toContain('delta')
  expect(drained.done).toBeDefined()
  for (const request of api.messages) {
    expect(bodyHas(request, SOLUTION)).toBe(false)
  }
  return String(drained.practice!.id)
}

describe('teaching system prompt and tools (#86)', () => {
  it('sends teaching system prompt and only ask_check_question on normal turns', async () => {
    const api = mockAnthropicApi({
      messages: () => sseResponse(assistantReply('Here is a short explanation.')),
    })
    const app = await appWithAccount()
    const chat = await createChat(app)

    const stream = await postChat(app, { chatId: chat.id, text: 'Explain B-trees briefly' })
    expectSseOk(stream.response)
    await expectDelta(stream.events, 'Here is a short explanation.')
    await expectDoneText(stream.events, 'Here is a short explanation.')

    const first = api.messages[0]
    expect(first).toBeDefined()
    const system = systemBlob(first!)
    expect(system.length).toBeGreaterThan(0)
    expect(system.toLowerCase()).toMatch(/explain|teach|learner|learning/)
    expect(system.toLowerCase()).toMatch(/skip|quiz|question|check/)

    const names = learningTools(first!)
    expect(names).toEqual(['ask_check_question'])
    expectNoDesktopTools(names)
  })

  it('streams explanation then appends the check question without dropping either', async () => {
    const explanation = 'Linked lists store elements in nodes with pointers.'
    const question = 'Have you implemented a linked list before?'
    mockAnthropicApi({
      messages: () => sseResponse(oneTool('ask_check_question', { question }, explanation)),
    })
    const app = await appWithAccount()
    const chat = await createChat(app)

    const stream = await postChat(app, { chatId: chat.id, text: 'Teach me linked lists' })
    expectSseOk(stream.response)
    const drained = await drainStream(stream.events)
    expect(drained.names).toContain('delta')
    expect(drained.names.indexOf('delta')).toBeLessThan(drained.names.indexOf('done'))
    expect(drained.done?.text).toContain(explanation)
    expect(drained.done?.text).toContain(question)
    expect(String(drained.done?.text).indexOf(explanation)).toBeLessThan(
      String(drained.done?.text).indexOf(question),
    )

    expect((await chatDetail(app, chat.id)).body.learning).toMatchObject({ pendingCheck: true })
    const messages = (await chatDetail(app, chat.id)).body.messages as { text: string }[]
    const assistant = messages.filter((m) => m.text.includes(question)).at(-1)
    expect(assistant?.text).toContain(explanation)
    expect(assistant?.text).toContain(question)
  })

  it('records a skipped check as skipped, not as a wrong answer', async () => {
    mockAnthropicApi({
      messages: (_request, index) =>
        index === 0
          ? sseResponse(
              oneTool('ask_check_question', { question: 'Have you seen linked lists before?' }),
            )
          : sseResponse(assistantReply('No problem — starting from the basics.')),
    })
    const app = await appWithAccount()
    const chat = await createChat(app)

    const check = await postChat(app, { chatId: chat.id, text: 'Teach me linked lists' })
    expectSseOk(check.response)
    const drained = await drainStream(check.events)
    expect(drained.names).not.toContain('practice')
    expect(drained.done).toBeDefined()

    expect((await chatDetail(app, chat.id)).body.learning).toMatchObject({ pendingCheck: true })

    const skip = await postChat(app, { chatId: chat.id, text: 'skip' })
    expectSseOk(skip.response)
    await drainStream(skip.events)

    const after = (await chatDetail(app, chat.id)).body
    const learning = after.learning as { pendingCheck?: boolean; skippedChecks?: number }
    expect(learning.pendingCheck).toBeFalsy()
    expect(learning.skippedChecks).toBeGreaterThanOrEqual(1)
    const joined = (after.messages as { text: string }[])
      .map((m) => m.text)
      .join('\n')
      .toLowerCase()
    expect(joined).not.toMatch(/wrong answer|incorrect answer|failed check/)
  })
})

describe('standalone practice (#87)', () => {
  it('gates practice tools and rejects unsolicited propose without opening a problem', async () => {
    const api = mockAnthropicApi({
      messages: (request) => {
        const names = toolNames(request)
        // Unsolicited: only check tool — model wrongly calls propose anyway.
        if (!names.includes('propose_practice_problem')) {
          return sseResponse(
            oneTool('propose_practice_problem', {
              statement: STATEMENT,
              solution: SOLUTION,
            }),
          )
        }
        return sseResponse(
          oneTool('propose_practice_problem', { statement: STATEMENT, solution: SOLUTION }),
        )
      },
    })
    const app = await appWithAccount()
    const chat = await createChat(app)

    const unsolicited = await postChat(app, {
      chatId: chat.id,
      text: 'please invent a problem without me asking',
    })
    expectSseOk(unsolicited.response)
    const bad = await drainStream(unsolicited.events)
    // Invalid tool may terminal-error or complete without practice; never opens a problem.
    expect(bad.practice).toBeUndefined()
    expect((await getPractice(app, chat.id)).body.problem).toBeNull()
    expect(bad.names).not.toContain('delta')
    for (const request of api.messages) {
      expect(bodyHas(request, SOLUTION)).toBe(false)
      expect(learningTools(request)).toEqual(['ask_check_question'])
    }

    vi.unstubAllGlobals()
    const practiceApi = mockAnthropicApi({
      messages: () =>
        sseResponse(
          oneTool('propose_practice_problem', {
            statement: STATEMENT,
            solution: SOLUTION,
          }),
        ),
    })
    const problemId = await openProblem(app, practiceApi, chat.id, 'action')
    const proposeReq = practiceApi.messages[0]!
    expect(learningTools(proposeReq)).toEqual(['propose_practice_problem'])
    expectNoDesktopTools(learningTools(proposeReq))
    expect((await getPractice(app, chat.id)).body.problem).toMatchObject({
      id: problemId,
      chatId: chat.id,
      statement: STATEMENT,
      status: 'active',
    })
    expect(JSON.stringify((await getPractice(app, chat.id)).body)).not.toContain(SOLUTION)
  })

  it('opens a problem from "Give me a problem" and keeps solution out of later teaching turns', async () => {
    const api = mockAnthropicApi({
      messages: (request) => {
        if (toolNames(request).includes('propose_practice_problem')) {
          return sseResponse(
            oneTool(
              'propose_practice_problem',
              { statement: STATEMENT, solution: SOLUTION },
              'ignore pre-tool prose',
            ),
          )
        }
        return sseResponse(assistantReply('Clarifying without the answer.'))
      },
    })
    const app = await appWithAccount()
    const chat = await createChat(app)
    const problemId = await openProblem(app, api, chat.id, 'phrase')

    const whileActive = await postChat(app, {
      chatId: chat.id,
      text: 'What assumptions does this problem make?',
    })
    expectSseOk(whileActive.response)
    await drainStream(whileActive.events)
    const activeOutbound = api.messages.at(-1)!
    expect(learningTools(activeOutbound)).toEqual(['ask_check_question'])
    expect(bodyHas(activeOutbound, STATEMENT)).toBe(true)
    expect(bodyHas(activeOutbound, SOLUTION)).toBe(false)

    await postPractice(app, chat.id, problemId, {
      action: 'leave',
      draft: 'my partial reasoning',
    })
    const afterLeave = await postChat(app, { chatId: chat.id, text: 'Remind me where I left off' })
    expectSseOk(afterLeave.response)
    await drainStream(afterLeave.events)
    const leaveOutbound = api.messages.at(-1)!
    expect(bodyHas(leaveOutbound, STATEMENT)).toBe(true)
    expect(bodyHas(leaveOutbound, 'my partial reasoning')).toBe(true)
    expect(bodyHas(leaveOutbound, SOLUTION)).toBe(false)
  })

  it('terminates a mixed tool batch without a second provider request or solution leak', async () => {
    const api = mockAnthropicApi({
      messages: () =>
        sseResponse(
          toolUseReply(
            [
              { name: 'bash', input: { command: 'cat /etc/passwd' } },
              {
                name: 'propose_practice_problem',
                input: { statement: STATEMENT, solution: SOLUTION },
              },
              { name: 'propose_practice_problem', input: { statement: 'missing solution only' } },
            ],
            'pre-tool without secret',
          ),
        ),
    })
    const app = await appWithAccount()
    const chat = await createChat(app)

    const practiceTurn = await postChat(app, { chatId: chat.id, action: 'practice' })
    expectSseOk(practiceTurn.response)
    const drained = await drainStream(practiceTurn.events)
    expect(drained.practice).toMatchObject({ statement: STATEMENT })
    expect(JSON.stringify(drained.practice)).not.toContain(SOLUTION)
    expect(drained.names).not.toContain('delta')
    expect(drained.done).toBeDefined()
    expect(api.messages).toHaveLength(1)
    expect(bodyHas(api.messages[0]!, SOLUTION)).toBe(false)
    expect(JSON.stringify((await getPractice(app, chat.id)).body)).not.toContain(SOLUTION)
  })

  it('rejects empty submit; leave/resume draft; reveal blocks submit', async () => {
    mockAnthropicApi({
      messages: () =>
        sseResponse(
          oneTool('propose_practice_problem', { statement: STATEMENT, solution: SOLUTION }),
        ),
    })
    const app = await appWithAccount()
    const chat = await createChat(app)
    const practiceTurn = await postChat(app, { chatId: chat.id, action: 'practice' })
    const problemId = String((await drainStream(practiceTurn.events)).practice!.id)

    const empty = await postPractice(app, chat.id, problemId, { action: 'submit', response: '   ' })
    expect(empty.status).toBeGreaterThanOrEqual(400)
    expect(empty.status).toBeLessThan(500)
    expect((await getPractice(app, chat.id)).body.problem).toMatchObject({
      id: problemId,
      status: 'active',
    })

    const left = await postPractice(app, chat.id, problemId, {
      action: 'leave',
      draft: 'my partial reasoning',
    })
    expect(left.status).toBe(200)
    expect(left.body).toMatchObject({
      id: problemId,
      draft: 'my partial reasoning',
      status: 'left',
    })
    expect(left.body).not.toHaveProperty('solution')

    const resumed = await postPractice(app, chat.id, problemId, { action: 'resume' })
    expect(resumed.status).toBe(200)
    expect(resumed.body).toMatchObject({
      draft: 'my partial reasoning',
      status: 'active',
    })
    expect(resumed.body).not.toHaveProperty('solution')

    const revealed = await postPractice(app, chat.id, problemId, { action: 'reveal' })
    expect(revealed.status).toBe(200)
    expect(revealed.body).toMatchObject({ status: 'revealed', solution: SOLUTION })
    expect(
      (
        await postPractice(app, chat.id, problemId, {
          action: 'submit',
          response: 'too late',
        })
      ).status,
    ).toBeGreaterThanOrEqual(400)
  })

  it('rejects foreign feedback attempt then binds attributed feedback to the owned attempt', async () => {
    mockAnthropicApi({
      messages: () =>
        sseResponse(
          oneTool('propose_practice_problem', { statement: STATEMENT, solution: SOLUTION }),
        ),
    })
    const app = await appWithAccount()
    const chat = await createChat(app)
    const practiceTurn = await postChat(app, { chatId: chat.id, action: 'practice' })
    const problemId = String((await drainStream(practiceTurn.events)).practice!.id)

    const submitted = await postPractice(app, chat.id, problemId, {
      action: 'submit',
      response: RESPONSE,
    })
    expect(submitted.status).toBe(200)
    expect(submitted.body).toMatchObject({ status: 'submitted', solution: SOLUTION })
    const attempt = (submitted.body as { attempt?: { id: string; classification: string } }).attempt
    expect(attempt).toMatchObject({ classification: 'independent' })
    expect(attempt?.id).toBeTruthy()

    vi.unstubAllGlobals()
    const foreignApi = mockAnthropicApi({
      messages: () =>
        sseResponse(
          oneTool(
            'give_attempt_feedback',
            {
              attemptId: '00000000-0000-4000-8000-000000000099',
              text: 'Should not bind',
            },
            'pre-tool ignore',
          ),
        ),
    })
    const badFeedback = await postChat(app, {
      chatId: chat.id,
      action: 'feedback',
      problemId,
    })
    expectSseOk(badFeedback.response)
    const badDrain = await drainStream(badFeedback.events)
    expect(badDrain.names).not.toContain('delta')
    const foreignReq = foreignApi.messages[0]!
    expect(learningTools(foreignReq)).toEqual(['give_attempt_feedback'])
    expectNoDesktopTools(learningTools(foreignReq))
    expect(bodyHas(foreignReq, RESPONSE)).toBe(true)
    expect(
      ((await getPractice(app, chat.id)).body.problem as { attempt?: { feedback?: unknown } })
        .attempt?.feedback,
    ).toBeUndefined()

    vi.unstubAllGlobals()
    const goodApi = mockAnthropicApi({
      messages: () =>
        sseResponse(
          oneTool('give_attempt_feedback', {
            attemptId: attempt!.id,
            text: 'Your reasoning about addition is solid.',
          }),
        ),
    })
    const good = await postChat(app, { chatId: chat.id, action: 'feedback', problemId })
    expectSseOk(good.response)
    const goodDrain = await drainStream(good.events)
    expect(goodDrain.names).not.toContain('delta')
    expect(goodDrain.done).toMatchObject({
      provider: 'anthropic',
      account: 'oauth',
      model: expect.any(String),
    })
    expect(bodyHas(goodApi.messages[0]!, RESPONSE)).toBe(true)
    expect(learningTools(goodApi.messages[0]!)).toEqual(['give_attempt_feedback'])

    const practice = (await getPractice(app, chat.id)).body.problem as {
      attempt?: {
        id: string
        response: string
        classification: string
        feedback?: { text: string; provider: string; account: string; model: string }
      }
      solution?: string
    }
    expect(practice.solution).toBe(SOLUTION)
    expect(practice.attempt).toMatchObject({
      id: attempt!.id,
      response: RESPONSE,
      classification: 'independent',
      feedback: {
        text: 'Your reasoning about addition is solid.',
        provider: 'anthropic',
        account: 'oauth',
      },
    })
    expect(practice.attempt?.feedback?.model).toBeTruthy()

    const messages = (await chatDetail(app, chat.id)).body.messages as { text: string }[]
    expect(messages.some((m) => m.text.includes('Your reasoning about addition is solid.'))).toBe(
      true,
    )
    expect(messages.some((m) => m.text.includes('Should not bind'))).toBe(false)
  })
})
