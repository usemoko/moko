import type { LearningStore } from '@moko/learning'
import { describe, expect, it, vi } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import {
  assistantReply,
  mockAnthropicApi,
  sseResponse,
  type AnthropicCalls,
  type MessagesRequest,
} from './chat/helpers'
import {
  ATTR,
  createChat,
  focusHarness,
  getFocus,
  JSON_NULL,
  refreshJson,
  seedSubmittedAttempt,
} from './focus-helpers'
import { postJson } from './helpers'
import { expectSseOk, readSse } from './sse'
import type { SseEvent } from './sse'

/**
 * Focus inspect, challenge revision, corrections (#91).
 * Seam: POST /chat learning tools + Focus GET/inspect over isolated stores.
 * revise_focus / correct_feedback run through scripted Anthropic tool_use, not
 * direct commitTurn for the actions under test.
 */

const PROBLEM_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const PROBLEM_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const SWITCHED_MODEL = 'claude-opus-5-5'
const CLAIM_TEXT = 'Added two and two independently.'
const CORRECTION_TEXT = 'Correction: the derivative of x^2 is 2x; earlier feedback was wrong.'

/**
 * @param {object} input - seed feedback on an attempt via commitTurn (setup only)
 * @returns {void}
 */
function seedFeedback(input: {
  learning: LearningStore
  chatId: string
  attemptId: string
  text: string
  attribution?: { provider: string; account: string; model: string }
}): void {
  const attr = input.attribution ?? ATTR
  const ok = input.learning.commitTurn(
    input.chatId,
    'feedback turn',
    {
      text: input.text,
      provider: attr.provider,
      account: attr.account,
      model: attr.model,
    },
    [{ kind: 'feedback', attemptId: input.attemptId, text: input.text }],
  )
  expect(ok).toBe(true)
}

function frame(name: string, data: Record<string, unknown>): string {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`
}

/** Anthropic SSE with one tool_use block (optional leading text). */
function toolUseReply(name: string, input: Record<string, unknown>, preText?: string): string {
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
  parts.push(
    frame('content_block_start', {
      type: 'content_block_start',
      index,
      content_block: { type: 'tool_use', id: 'toolu_focus_1', name, input: {} },
    }),
    frame('content_block_delta', {
      type: 'content_block_delta',
      index,
      delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) },
    }),
    frame('content_block_stop', { type: 'content_block_stop', index }),
    frame('message_delta', {
      type: 'message_delta',
      delta: { stop_reason: 'tool_use' },
      usage: { output_tokens: 4 },
    }),
    frame('message_stop', { type: 'message_stop' }),
  )
  return parts.join('')
}

async function postChatBody(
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

async function drainChat(events: AsyncGenerator<SseEvent>): Promise<{
  names: string[]
  done?: Record<string, unknown>
  error?: string
}> {
  const names: string[] = []
  let done: Record<string, unknown> | undefined
  let error: string | undefined
  for (;;) {
    const next = await events.next()
    if (next.done) break
    names.push(next.value.event)
    if (next.value.event === 'done') {
      done = JSON.parse(next.value.data) as Record<string, unknown>
      break
    }
    if (next.value.event === 'error') {
      error = next.value.data
      break
    }
  }
  return { names, done, error }
}

function learningTools(request: MessagesRequest): string[] {
  const tools = request.body.tools
  if (!Array.isArray(tools)) return []
  return tools
    .map((tool) => (tool && typeof tool === 'object' && 'name' in tool ? String(tool.name) : ''))
    .filter((name) => name.length > 0 && name !== '__pi_deferred_placeholder__')
}

function bodyHas(request: MessagesRequest, needle: string): boolean {
  return JSON.stringify(request.body).includes(needle)
}

async function inspectAttempt(
  app: { request: (url: string) => Promise<Response> },
  chatId: string,
  attemptId: string,
): Promise<{
  status: number
  body: {
    attempt?: {
      statement: string
      response: string
      feedback: { text: string; provider: string; account: string; model: string } | null
      corrections: { text: string; provider: string; account: string; model: string }[]
      help: unknown[]
    }
    error?: unknown
  }
}> {
  const response = await app.request(`http://127.0.0.1/chats/${chatId}/focus/attempts/${attemptId}`)
  return {
    status: response.status,
    body: (await response.json()) as {
      attempt?: {
        statement: string
        response: string
        feedback: { text: string; provider: string; account: string; model: string } | null
        corrections: { text: string; provider: string; account: string; model: string }[]
        help: unknown[]
      }
      error?: unknown
    },
  }
}

async function selectModel(
  app: AgentApp,
  selection: { provider: string; account: string; model: string },
): Promise<void> {
  const response = await postJson(app, '/auth/selection', selection)
  expect(response.status).toBe(204)
}

describe('Focus challenge revises interpretation immutably', () => {
  it('revises via revise_focus on POST /chat, withdraws next step, leaves feedback untouched', async () => {
    const { app, server, learning } = await focusHarness()
    const chat = await createChat(server)
    const attemptId = seedSubmittedAttempt({
      learning,
      chatId: chat.id,
      problemId: PROBLEM_A,
      statement: 'Compute 2+2',
      response: '4',
    })
    seedFeedback({
      learning,
      chatId: chat.id,
      attemptId,
      text: 'Correct — you added two and two.',
    })
    await refreshJson(app, chat.id, {
      claims: [
        { text: CLAIM_TEXT, attemptIds: [attemptId] },
        { text: 'Shows mastery of arithmetic.', attemptIds: [attemptId] },
      ],
      nextStep: { kind: 'fresh-problem', text: 'Try 3+5 next.' },
    })
    const before = await getFocus(app, chat.id)
    expect(before.focus?.claims).toEqual([{ text: CLAIM_TEXT, attemptIds: [attemptId] }])
    expect(before.focus?.nextStep).toEqual({
      kind: 'fresh-problem',
      text: 'Try 3+5 next.',
    })

    vi.unstubAllGlobals()
    const api: AnthropicCalls = mockAnthropicApi({
      messages: () =>
        sseResponse(
          toolUseReply(
            'revise_focus',
            {
              claims: [
                {
                  text: 'Evidence is mixed on whether the sum was independent.',
                  attemptIds: [attemptId],
                  uncertain: true,
                },
              ],
              nextStep: null,
            },
            'Agreed; the claim is overstated.',
          ),
        ),
    })

    const turn = await postChatBody(server, {
      chatId: chat.id,
      text: 'I challenge that claim — the evidence is mixed.',
      discussion: {
        scope: 'focus',
        claimText: CLAIM_TEXT,
        attemptIds: [attemptId],
      },
    })
    expectSseOk(turn.response)
    const drained = await drainChat(turn.events)
    expect(drained.error).toBeUndefined()
    expect(drained.done).toBeDefined()
    expect(drained.done).toMatchObject({
      provider: 'anthropic',
      account: 'oauth',
    })

    const first = api.messages[0]
    expect(first).toBeDefined()
    expect(learningTools(first!)).toEqual(
      expect.arrayContaining(['ask_check_question', 'correct_feedback', 'revise_focus']),
    )
    expect(bodyHas(first!, CLAIM_TEXT)).toBe(true)
    expect(bodyHas(first!, attemptId)).toBe(true)

    const revised = await getFocus(app, chat.id)
    expect(revised.focus?.claims).toEqual([
      {
        text: 'Evidence is mixed on whether the sum was independent.',
        attemptIds: [attemptId],
        uncertain: true,
      },
    ])
    expect(revised.focus?.nextStep).toBe(JSON_NULL)

    const inspect = await inspectAttempt(app, chat.id, attemptId)
    expect(inspect.status).toBe(200)
    expect(inspect.body.attempt?.response).toBe('4')
    expect(inspect.body.attempt?.feedback).toEqual({
      text: 'Correct — you added two and two.',
      provider: ATTR.provider,
      account: ATTR.account,
      model: ATTR.model,
    })
    expect(inspect.body.attempt?.corrections).toEqual([])
  })
})

describe('Focus corrections append-only across model switch', () => {
  it('records correct_feedback via POST /chat after selection switch; inspect keeps original', async () => {
    const { app, server, learning } = await focusHarness()
    const chat = await createChat(server)
    const attemptId = seedSubmittedAttempt({
      learning,
      chatId: chat.id,
      problemId: PROBLEM_B,
      statement: 'Differentiate x^2',
      response: '2x',
    })
    seedFeedback({
      learning,
      chatId: chat.id,
      attemptId,
      text: 'Wrong — the derivative is x.',
      attribution: ATTR,
    })

    await selectModel(server, {
      provider: 'anthropic',
      account: 'oauth',
      model: SWITCHED_MODEL,
    })

    const api: AnthropicCalls = mockAnthropicApi({
      messages: (request, index) => {
        if (index === 0) {
          return sseResponse(
            toolUseReply('correct_feedback', {
              attemptId,
              text: CORRECTION_TEXT,
            }),
          )
        }
        // Follow-up turn after switch: outbound projection must still carry the correction.
        expect(bodyHas(request, CORRECTION_TEXT)).toBe(true)
        expect(learningTools(request)).toEqual(
          expect.arrayContaining(['ask_check_question', 'correct_feedback']),
        )
        expect(learningTools(request)).not.toContain('revise_focus')
        return sseResponse(assistantReply('Noted the correction for later recap.'))
      },
    })

    const correct = await postChatBody(server, {
      chatId: chat.id,
      text: 'Earlier feedback on that attempt was wrong.',
    })
    expectSseOk(correct.response)
    const corrected = await drainChat(correct.events)
    expect(corrected.error).toBeUndefined()
    expect(corrected.done).toMatchObject({
      text: CORRECTION_TEXT,
      provider: 'anthropic',
      account: 'oauth',
      model: SWITCHED_MODEL,
    })
    expect(learningTools(api.messages[0]!)).toEqual(
      expect.arrayContaining(['ask_check_question', 'correct_feedback']),
    )
    expect(learningTools(api.messages[0]!)).not.toContain('revise_focus')

    const inspect = await inspectAttempt(app, chat.id, attemptId)
    expect(inspect.status).toBe(200)
    expect(inspect.body.attempt?.statement).toBe('Differentiate x^2')
    expect(inspect.body.attempt?.response).toBe('2x')
    expect(inspect.body.attempt?.feedback).toEqual({
      text: 'Wrong — the derivative is x.',
      provider: ATTR.provider,
      account: ATTR.account,
      model: ATTR.model,
    })
    expect(inspect.body.attempt?.corrections).toHaveLength(1)
    expect(inspect.body.attempt?.corrections[0]).toMatchObject({
      text: CORRECTION_TEXT,
      provider: 'anthropic',
      account: 'oauth',
      model: SWITCHED_MODEL,
    })

    // Practice projection still carries original feedback + corrections after switch.
    const practice = learning.readPractice(chat.id)
    expect(practice?.attempt?.feedback?.text).toBe('Wrong — the derivative is x.')
    expect(practice?.attempt?.corrections?.[0]?.text).toBe(CORRECTION_TEXT)

    // Later turn outbound (system + history) still surfaces the correction after switch.
    const followUp = await postChatBody(server, {
      chatId: chat.id,
      text: 'Recap what we corrected.',
    })
    expectSseOk(followUp.response)
    const followDrain = await drainChat(followUp.events)
    expect(followDrain.error).toBeUndefined()
    expect(followDrain.done).toMatchObject({ model: SWITCHED_MODEL })
    expect(api.messages).toHaveLength(2)
    expect(bodyHas(api.messages[1]!, CORRECTION_TEXT)).toBe(true)

    // Focus evidence payload for refresh also includes corrections.
    const evidence = learning.focus.modelInput(chat.id)
    expect(evidence).toBeTypeOf('string')
    expect(evidence).toMatch(/earlier feedback was wrong/u)
  })
})

describe('Focus inspect rejects foreign attempts', () => {
  it('returns 404 for unknown attempt ids', async () => {
    const { app, server } = await focusHarness()
    const chat = await createChat(server)
    const missing = await inspectAttempt(app, chat.id, '99999999-9999-4999-8999-999999999999')
    expect(missing.status).toBe(404)
  })
})

describe('Focus discussion reference scope', () => {
  it('rejects stale or foreign discussion refs on POST /chat before the provider runs', async () => {
    const { app, server, learning } = await focusHarness()
    const chat = await createChat(server)
    const other = await createChat(server)
    const attemptId = seedSubmittedAttempt({
      learning,
      chatId: chat.id,
      problemId: PROBLEM_A,
      statement: 'Compute 2+2',
      response: '4',
    })
    const foreignAttempt = seedSubmittedAttempt({
      learning,
      chatId: other.id,
      problemId: PROBLEM_B,
      statement: 'Compute 3+3',
      response: '6',
    })
    await refreshJson(app, chat.id, {
      claims: [{ text: CLAIM_TEXT, attemptIds: [attemptId] }],
      nextStep: { kind: 'fresh-problem', text: 'Try 3+5 next.' },
    })

    vi.unstubAllGlobals()
    const api = mockAnthropicApi({
      messages: () => {
        throw new Error('provider must not run for out-of-scope discussion')
      },
    })

    const stale = await postChatBody(server, {
      chatId: chat.id,
      text: 'Discuss this claim',
      discussion: {
        scope: 'focus',
        claimText: 'Stale claim text that was never stored.',
        attemptIds: [attemptId],
      },
    })
    expect(stale.response.status).toBe(400)
    expect(await stale.response.json()).toMatchObject({
      error: 'discussion reference is not in the current Focus scope',
    })

    const foreign = await postChatBody(server, {
      chatId: chat.id,
      text: 'Discuss this claim',
      discussion: {
        scope: 'focus',
        claimText: CLAIM_TEXT,
        attemptIds: [foreignAttempt],
      },
    })
    expect(foreign.response.status).toBe(400)
    expect(await foreign.response.json()).toMatchObject({
      error: 'discussion reference is not in the current Focus scope',
    })

    const wrongChat = await postChatBody(server, {
      chatId: other.id,
      text: 'Discuss this claim',
      discussion: {
        scope: 'focus',
        claimText: CLAIM_TEXT,
        attemptIds: [attemptId],
      },
    })
    expect(wrongChat.response.status).toBe(400)
    expect(await wrongChat.response.json()).toMatchObject({
      error: 'discussion reference is not in the current Focus scope',
    })

    expect(api.messages).toHaveLength(0)

    // In-scope discussion still reaches the provider with revise_focus unlocked.
    vi.unstubAllGlobals()
    const okApi = mockAnthropicApi({
      messages: () => sseResponse(assistantReply('Holding the claim for discussion only.')),
    })
    const ok = await postChatBody(server, {
      chatId: chat.id,
      text: 'Let us discuss this claim without revising yet.',
      discussion: {
        scope: 'focus',
        claimText: CLAIM_TEXT,
        attemptIds: [attemptId],
      },
    })
    expectSseOk(ok.response)
    const drained = await drainChat(ok.events)
    expect(drained.error).toBeUndefined()
    expect(learningTools(okApi.messages[0]!)).toEqual(
      expect.arrayContaining(['revise_focus', 'correct_feedback']),
    )
  })
})
