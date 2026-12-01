/**
 * SIWC terminal grounding mark, #89 practice continuity, and #98 solution
 * passage withhold at the HTTP seam.
 */

import { describe, expect, it, vi } from 'vite-plus/test'

import {
  assistantReply,
  createChat,
  mockAnthropicApi,
  sseResponse,
  startChatStream,
} from './chat/helpers'
import type { AnthropicCalls } from './chat/helpers'
import {
  assertSiwcGroundingBlocked,
  createProjectChat,
  findAccount,
  harness,
  listAccountsAfterReopen,
  listSessionAccounts,
  requireSiwcAccount,
  seedPdfSource,
} from './grounded-turns-harness'
import { mockSiwcTerminal, systemBlob } from './grounded-turns-mocks'
import { CHAT_COMPLETIONS_URL, kimiChatReply } from './kimi/helpers'
import { expectDelta, expectDoneText, expectError, expectSseOk, readSse } from './sse'
import type { SseEvent } from './sse'

const HELP_FALLBACK =
  'I can clarify what the problem asks, offer a hint you can accept above the chat, or note if a solution was given away. Ask about the problem when you are ready.'

const SOLUTION_MARKER = 'SOLUTION_PASSAGE_ALPHA_quorum_majority_vote'
const OPEN_MARKER = 'OPEN_PASSAGE_BETA_replica_lag_notes'
const HIDDEN_SOLUTION = 'HIDDEN_SOLUTION_TOKEN_must_not_appear'
const PROBLEM_STATEMENT = 'Using the guide, what is majority quorum?'

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input
  return input instanceof URL ? input.href : input.url
}

function kimiChunk(delta: Record<string, unknown>, extra: Record<string, unknown> = {}): string {
  return `data: ${JSON.stringify({
    id: 'chatcmpl-test',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'k3',
    choices: [{ index: 0, ...delta }],
    ...extra,
  })}\n\n`
}

function kimiToolReply(name: string, input: Record<string, unknown>): string {
  const args = JSON.stringify(input)
  return [
    // oxlint-disable-next-line unicorn/no-null -- OpenAI stream fixture
    kimiChunk({
      delta: {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            index: 0,
            id: 'call_sol_1',
            type: 'function',
            function: { name, arguments: '' },
          },
        ],
      },
      finish_reason: null,
    }),
    // oxlint-disable-next-line unicorn/no-null -- OpenAI stream fixture
    kimiChunk({
      delta: {
        tool_calls: [{ index: 0, function: { arguments: args } }],
      },
      finish_reason: null,
    }),
    kimiChunk(
      { delta: {}, finish_reason: 'tool_calls' },
      { usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 } },
    ),
    'data: [DONE]\n\n',
  ].join('')
}

function kimiTools(body: Record<string, unknown>): string[] {
  const tools = body.tools
  if (!Array.isArray(tools)) return []
  const names: string[] = []
  for (const tool of tools) {
    if (tool !== null && typeof tool === 'object' && 'function' in tool) {
      const fn = tool.function
      if (fn !== null && typeof fn === 'object' && 'name' in fn && typeof fn.name === 'string') {
        names.push(fn.name)
      }
    } else if (
      tool !== null &&
      typeof tool === 'object' &&
      'name' in tool &&
      typeof tool.name === 'string'
    ) {
      names.push(tool.name)
    }
  }
  return names
}

function mockKimiChatSequence(reply: (body: Record<string, unknown>, index: number) => string): {
  chats: Record<string, unknown>[]
} {
  const chats: Record<string, unknown>[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = requestUrl(input)
      if (url !== CHAT_COMPLETIONS_URL) {
        throw new Error(`unexpected fetch: ${url}`)
      }
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      chats.push(body)
      return sseResponse(reply(body, chats.length - 1))
    }),
  )
  return { chats }
}

/** Drain through optional deltas to terminal practice+done frames. */
async function drainPractice(
  events: AsyncGenerator<SseEvent>,
): Promise<{ practice: Record<string, unknown>; done: Record<string, unknown> }> {
  let practice: Record<string, unknown> | undefined
  let done: Record<string, unknown> | undefined
  for await (const event of events) {
    if (event.event === 'practice') {
      practice = JSON.parse(event.data) as Record<string, unknown>
    } else if (event.event === 'done') {
      done = JSON.parse(event.data) as Record<string, unknown>
      break
    } else if (event.event === 'error') {
      throw new Error(`unexpected error event: ${event.data}`)
    }
  }
  expect(practice).toBeDefined()
  expect(done).toBeDefined()
  return { practice: practice!, done: done! }
}

/** Skip optional text deltas then assert terminal done text (help has no deltas). */
async function expectSettledDone(
  events: AsyncGenerator<SseEvent>,
  text: string,
): Promise<Record<string, unknown>> {
  for await (const event of events) {
    if (event.event === 'delta') continue
    if (event.event === 'done') {
      const data = JSON.parse(event.data) as Record<string, unknown>
      expect(data).toMatchObject({ text })
      return data
    }
    if (event.event === 'error') {
      throw new Error(`unexpected error event: ${event.data}`)
    }
  }
  throw new Error('stream ended before done')
}

/** Learner-facing payloads must never carry solution text or passage-id fields. */
function assertNoSolutionLeak(payload: Record<string, unknown>): void {
  expect(payload).not.toHaveProperty('solution')
  expect(payload).not.toHaveProperty('solutionPassageIds')
  expect(payload).not.toHaveProperty('solution_passage_ids')
  expect(JSON.stringify(payload)).not.toContain(HIDDEN_SOLUTION)
}

async function runSiwcTerminalError(
  app: Awaited<ReturnType<typeof harness>>['app'],
): Promise<void> {
  mockSiwcTerminal()
  const stream = await startChatStream(app, 'Hi')
  await expectError(stream.events, 'subscription_sharing_user_not_eligible')
}

async function caseSiwcTerminalMark(): Promise<void> {
  const { app, session, store } = await harness('openai')
  const siwc = requireSiwcAccount(await listSessionAccounts(session))
  expect(siwc.groundingEligible).toBe(true)
  await runSiwcTerminalError(app)
  const after = await listSessionAccounts(session)
  assertSiwcGroundingBlocked(after, store, siwc.key)
  expect(after).toHaveLength(1)
}

async function caseSiwcTerminalSurvivesReopen(): Promise<void> {
  const first = await harness('openai')
  const siwc = requireSiwcAccount(await listSessionAccounts(first.session))
  expect(siwc.groundingEligible).toBe(true)
  await runSiwcTerminalError(first.app)
  expect(first.store.isGroundingIneligible('openai', siwc.key)).toBe(true)
  const accounts = await listAccountsAfterReopen(first.storePath)
  expect(findAccount(accounts, { provider: 'openai', type: 'oauth' })).toMatchObject({
    key: siwc.key,
    groundingEligible: false,
  })
}

async function runProjectGoalTurn(args: {
  app: Awaited<ReturnType<typeof harness>>['app']
  learning: Awaited<ReturnType<typeof harness>>['learning']
  accountKey: string
  calls: AnthropicCalls
}): Promise<void> {
  const { projectId, chatId } = await createProjectChat(args.app, {
    title: 'Practice project',
    goal: 'Master quorum proofs',
  })
  expect(args.learning.grounding.confirm(projectId, 'anthropic', args.accountKey)).toBe(true)
  seedPdfSource(args.learning, projectId, {
    name: 'Cooking',
    passages: [{ text: 'Bake bread at 200C for forty minutes with steam.', page: 1 }],
  })
  const stream = await startChatStream(args.app, 'Walk me through the project goal briefly', chatId)
  expectSseOk(stream.response)
  await expectDelta(stream.events, 'ok')
  await expectDoneText(stream.events, 'ok')
  const system = systemBlob(args.calls.messages[0]!)
  expect(system).toContain('Master quorum proofs')
  expect(system).not.toContain('Project source excerpts')
}

async function runStandalonePractice(args: {
  app: Awaited<ReturnType<typeof harness>>['app']
  learning: Awaited<ReturnType<typeof harness>>['learning']
  accountKey: string
  calls: AnthropicCalls
}): Promise<void> {
  const standalone = await createChat(args.app)
  const seeded = args.learning.commitTurn(
    standalone.id,
    'Please give me a fresh practice problem.',
    {
      text: 'Prove majority quorum.',
      provider: 'anthropic',
      account: args.accountKey,
      model: 'claude-sonnet-5-5',
    },
    [
      {
        kind: 'problem',
        id: '11111111-1111-4111-8111-111111111111',
        statement: 'ACTIVE_PROBLEM_STATEMENT: prove majority quorum size.',
        solution: 'HIDDEN_SOLUTION_TOKEN_must_not_appear',
      },
    ],
  )
  expect(seeded).toBe(true)
  const stream = await startChatStream(args.app, 'I am stuck on the first step', standalone.id)
  expectSseOk(stream.response)
  await expectDoneText(stream.events, HELP_FALLBACK)
  const system = systemBlob(args.calls.messages[1]!)
  expect(system).toContain('ACTIVE_PROBLEM_STATEMENT')
  expect(system).not.toContain('HIDDEN_SOLUTION_TOKEN')
}

async function casePracticeContinuity(): Promise<void> {
  const { app, learning, session } = await harness('anthropic')
  const calls: AnthropicCalls = mockAnthropicApi({
    messages: () => sseResponse(assistantReply('ok')),
  })
  const accounts = await listSessionAccounts(session)
  const accountKey = findAccount(accounts, { provider: 'anthropic' })!.key
  await runProjectGoalTurn({ app, learning, accountKey, calls })
  await runStandalonePractice({ app, learning, accountKey, calls })
}

async function seedGroundedProject(
  app: Awaited<ReturnType<typeof harness>>['app'],
  learning: Awaited<ReturnType<typeof harness>>['learning'],
  accountKey: string,
): Promise<{
  projectId: string
  chatId: string
  solutionPassageId: string
  openPassageId: string
  sourceId: string
}> {
  const { projectId, chatId } = await createProjectChat(app, {
    title: 'Withhold project',
    goal: 'Learn quorum voting',
  })
  expect(learning.grounding.confirm(projectId, 'kimi-coding', accountKey)).toBe(true)
  const { sourceId } = seedPdfSource(learning, projectId, {
    name: 'Quorum Guide',
    passages: [
      {
        text: `${SOLUTION_MARKER}: a majority of voting nodes must agree before commit.`,
        page: 2,
      },
      {
        text: `${OPEN_MARKER}: followers may lag until the next heartbeat.`,
        page: 5,
      },
    ],
  })
  const passages = learning.sources.passages(projectId) ?? []
  const solution = passages.find((passage) => passage.text.includes(SOLUTION_MARKER))
  const open = passages.find((passage) => passage.text.includes(OPEN_MARKER))
  expect(solution?.id).toEqual(expect.any(String))
  expect(open?.id).toEqual(expect.any(String))
  const detail = learning.sources.read(projectId, sourceId)
  expect(JSON.stringify(detail)).not.toMatch(new RegExp(`"id"\\s*:\\s*"${solution!.id}"`))
  return {
    projectId,
    chatId,
    solutionPassageId: solution!.id,
    openPassageId: open!.id,
    sourceId,
  }
}

async function postPracticeAction(
  app: Awaited<ReturnType<typeof harness>>['app'],
  chatId: string,
  problemId: string,
  body: Record<string, unknown>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await app.request(`http://127.0.0.1/chats/${chatId}/practice/${problemId}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
  }
}

async function proposeWithSolutionPassages(args: {
  app: Awaited<ReturnType<typeof harness>>['app']
  chats: Record<string, unknown>[]
  solutionPassageId: string
  chatId: string
  /** When true, use synthetic action:practice (grounds via Project goal). */
  viaAction?: boolean
}): Promise<string> {
  const before = args.chats.length
  const body = args.viaAction
    ? { chatId: args.chatId, action: 'practice' as const }
    : {
        chatId: args.chatId,
        text: 'Give me a practice problem about majority quorum and replica lag',
      }
  const response = await args.app.request('http://127.0.0.1/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  expectSseOk(response)
  const { practice, done } = await drainPractice(
    readSse(response.body as ReadableStream<Uint8Array>),
  )
  expect(practice).toMatchObject({ statement: PROBLEM_STATEMENT })
  assertNoSolutionLeak(practice)
  assertNoSolutionLeak(done)
  expect(done).toMatchObject({ text: PROBLEM_STATEMENT })

  // Structured problem mode: single provider call; no second request after tool.
  expect(args.chats.length).toBe(before + 1)
  const proposeBody = args.chats[before]!
  expect(kimiTools(proposeBody)).toContain('propose_practice_problem')
  const blob = JSON.stringify(proposeBody)
  expect(blob).toContain(SOLUTION_MARKER)
  expect(blob).toContain(`passage ${args.solutionPassageId}`)
  if (!args.viaAction) {
    // Learner text names both markers; action path grounds from the goal only.
    expect(blob).toContain(OPEN_MARKER)
  }

  const practiceGet = await args.app.request(`http://127.0.0.1/chats/${args.chatId}/practice`)
  expect(practiceGet.status).toBe(200)
  const stored = (await practiceGet.json()) as { problem: Record<string, unknown> | null }
  expect(stored.problem).toMatchObject({ status: 'active', statement: PROBLEM_STATEMENT })
  expect(stored.problem).not.toBeNull()
  assertNoSolutionLeak(stored.problem as Record<string, unknown>)

  return String(practice.id)
}

async function assertWithheldOnOutbound(args: {
  app: Awaited<ReturnType<typeof harness>>['app']
  chats: Record<string, unknown>[]
  chatId: string
  text: string
  doneText: string
}): Promise<void> {
  const before = args.chats.length
  const stream = await startChatStream(args.app, args.text, args.chatId)
  expectSseOk(stream.response)
  await expectSettledDone(stream.events, args.doneText)
  expect(args.chats.length).toBe(before + 1)
  const blob = JSON.stringify(args.chats[before]!)
  expect(blob).toContain(OPEN_MARKER)
  expect(blob).not.toContain(SOLUTION_MARKER)
  expect(blob).not.toContain(HIDDEN_SOLUTION)
}

async function assertRestoredOnOutbound(args: {
  app: Awaited<ReturnType<typeof harness>>['app']
  chats: Record<string, unknown>[]
  chatId: string
  text: string
}): Promise<void> {
  const before = args.chats.length
  const stream = await startChatStream(args.app, args.text, args.chatId)
  expectSseOk(stream.response)
  await expectDelta(stream.events, 'grounded-ok')
  await expectDoneText(stream.events, 'grounded-ok')
  expect(args.chats.length).toBe(before + 1)
  const blob = JSON.stringify(args.chats[before]!)
  expect(blob).toContain(SOLUTION_MARKER)
  expect(blob).toContain(OPEN_MARKER)
}

async function assertFeedbackGroundsSolution(args: {
  app: Awaited<ReturnType<typeof harness>>['app']
  chats: Record<string, unknown>[]
  chatId: string
  problemId: string
}): Promise<void> {
  const before = args.chats.length
  const response = await args.app.request('http://127.0.0.1/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      chatId: args.chatId,
      action: 'feedback',
      problemId: args.problemId,
    }),
  })
  expectSseOk(response)
  await expectSettledDone(readSse(response.body as ReadableStream<Uint8Array>), 'Solid attempt.')
  expect(args.chats.length).toBe(before + 1)
  const blob = JSON.stringify(args.chats[before]!)
  // Synthetic feedback text is uninformative; problem+response must ground.
  expect(blob).toContain(SOLUTION_MARKER)
  expect(kimiTools(args.chats[before]!)).toContain('give_attempt_feedback')
}

async function caseWithholdUntilSubmit(): Promise<void> {
  let solutionPassageId = ''
  let feedbackAttemptId = ''
  const { app, learning, session, store } = await harness('kimi')
  const { chats } = mockKimiChatSequence((body) => {
    if (kimiTools(body).includes('propose_practice_problem')) {
      return kimiToolReply('propose_practice_problem', {
        statement: PROBLEM_STATEMENT,
        solution: HIDDEN_SOLUTION,
        solutionPassageIds: [solutionPassageId],
      })
    }
    if (kimiTools(body).includes('give_attempt_feedback')) {
      return kimiToolReply('give_attempt_feedback', {
        attemptId: feedbackAttemptId,
        text: 'Solid attempt.',
      })
    }
    return kimiChatReply('grounded-ok')
  })
  const accountKey = findAccount(await listSessionAccounts(session), {
    provider: 'kimi-coding',
  })!.key
  const seeded = await seedGroundedProject(app, learning, accountKey)
  solutionPassageId = seeded.solutionPassageId

  const problemId = await proposeWithSolutionPassages({
    app,
    chats,
    solutionPassageId,
    chatId: seeded.chatId,
  })

  await assertWithheldOnOutbound({
    app,
    chats,
    chatId: seeded.chatId,
    text: 'Explain majority quorum and replica lag from the guide',
    doneText: HELP_FALLBACK,
  })

  const left = await postPracticeAction(app, seeded.chatId, problemId, {
    action: 'leave',
    draft: 'still working',
  })
  expect(left.status).toBe(200)
  expect(left.body).toMatchObject({ status: 'left' })
  assertNoSolutionLeak(left.body)

  await assertWithheldOnOutbound({
    app,
    chats,
    chatId: seeded.chatId,
    text: 'Remind me about majority quorum and replica lag',
    doneText: 'grounded-ok',
  })

  const resumed = await postPracticeAction(app, seeded.chatId, problemId, { action: 'resume' })
  expect(resumed.status).toBe(200)
  expect(resumed.body).toMatchObject({ status: 'active' })
  assertNoSolutionLeak(resumed.body)

  const submitted = await postPracticeAction(app, seeded.chatId, problemId, {
    action: 'submit',
    response: 'majority of voting nodes',
  })
  expect(submitted.status).toBe(200)
  expect(submitted.body).toMatchObject({ status: 'submitted', solution: HIDDEN_SOLUTION })
  expect(submitted.body).not.toHaveProperty('solutionPassageIds')
  expect(submitted.body).not.toHaveProperty('solution_passage_ids')
  const attempt = submitted.body.attempt as { id?: string } | undefined
  expect(attempt?.id).toEqual(expect.any(String))
  feedbackAttemptId = String(attempt!.id)
  const feedbackRequest = (grounding?: string) =>
    app.request('http://127.0.0.1/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chatId: seeded.chatId, action: 'feedback', problemId, grounding }),
    })
  const beforeBlocked = chats.length
  const general = await feedbackRequest('general-help')
  expect(general.status).toBe(409)
  expect(JSON.stringify(await general.json())).toMatch(/eligible account.*confirm/i)
  expect(chats).toHaveLength(beforeBlocked)

  store.upsertAuthCredential('kimi-coding', {
    type: 'api_key',
    key: 'another-kimi-console-key-grounding-test-987654321',
  })
  const accounts = await listSessionAccounts(session)
  const other = accounts.find(
    (account) => account.provider === 'kimi-coding' && account.key !== accountKey,
  )
  expect(other).toBeDefined()
  const modelsResponse = await app.request('http://127.0.0.1/auth/models')
  const models = (await modelsResponse.json()) as {
    providers: { provider: string; models: { id: string }[] }[]
  }
  const model = models.providers.find((entry) => entry.provider === 'kimi-coding')!.models[0]!.id
  const selectAccount = (account: string) =>
    app.request('http://127.0.0.1/auth/selection', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'kimi-coding', account, model }),
    })
  expect((await selectAccount(other!.key)).status).toBe(204)
  const unconfirmed = await feedbackRequest()
  expectSseOk(unconfirmed)
  const events = readSse(unconfirmed.body as ReadableStream<Uint8Array>)
  const event = await events.next()
  expect(event.value?.event).toBe('confirmation-required')
  expect(chats).toHaveLength(beforeBlocked)

  const generalText = await app.request('http://127.0.0.1/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      chatId: seeded.chatId,
      text: 'Explain in general',
      grounding: 'general-help',
    }),
  })
  expectSseOk(generalText)
  await expectSettledDone(readSse(generalText.body as ReadableStream<Uint8Array>), 'grounded-ok')
  expect(JSON.stringify(chats.at(-1))).not.toContain(HIDDEN_SOLUTION)
  expect((await selectAccount(accountKey)).status).toBe(204)

  await assertRestoredOnOutbound({
    app,
    chats,
    chatId: seeded.chatId,
    text: 'Explain majority quorum and replica lag from the guide again',
  })

  await assertFeedbackGroundsSolution({
    app,
    chats,
    chatId: seeded.chatId,
    problemId,
  })
}

async function caseWithholdUntilReveal(): Promise<void> {
  let solutionPassageId = ''
  const { app, learning, session } = await harness('kimi')
  const { chats } = mockKimiChatSequence((body) => {
    if (kimiTools(body).includes('propose_practice_problem')) {
      return kimiToolReply('propose_practice_problem', {
        statement: PROBLEM_STATEMENT,
        solution: HIDDEN_SOLUTION,
        solutionPassageIds: [solutionPassageId],
      })
    }
    return kimiChatReply('grounded-ok')
  })
  const accountKey = findAccount(await listSessionAccounts(session), {
    provider: 'kimi-coding',
  })!.key
  const seeded = await seedGroundedProject(app, learning, accountKey)
  solutionPassageId = seeded.solutionPassageId

  const problemId = await proposeWithSolutionPassages({
    app,
    chats,
    solutionPassageId,
    chatId: seeded.chatId,
    viaAction: true,
  })

  await assertWithheldOnOutbound({
    app,
    chats,
    chatId: seeded.chatId,
    text: 'Explain majority quorum and replica lag from the guide',
    doneText: HELP_FALLBACK,
  })

  const revealed = await postPracticeAction(app, seeded.chatId, problemId, { action: 'reveal' })
  expect(revealed.status).toBe(200)
  expect(revealed.body).toMatchObject({ status: 'revealed', solution: HIDDEN_SOLUTION })
  expect(revealed.body).not.toHaveProperty('solutionPassageIds')
  expect(revealed.body).not.toHaveProperty('solution_passage_ids')

  await assertRestoredOnOutbound({
    app,
    chats,
    chatId: seeded.chatId,
    text: 'Explain majority quorum and replica lag from the guide again',
  })
}

async function caseFeedbackRequiresConsentWithoutMatchingExcerpt(): Promise<void> {
  let passageId = ''
  const { app, learning, session, store } = await harness('kimi')
  const { chats } = mockKimiChatSequence(() =>
    kimiToolReply('propose_practice_problem', {
      statement: 'Solve the puzzle.',
      solution: HIDDEN_SOLUTION,
      solutionPassageIds: [passageId],
    }),
  )
  const accountKey = findAccount(await listSessionAccounts(session), {
    provider: 'kimi-coding',
  })!.key
  const seeded = await seedGroundedProject(app, learning, accountKey)
  passageId = seeded.solutionPassageId
  const response = await app.request('http://127.0.0.1/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chatId: seeded.chatId, action: 'practice' }),
  })
  expectSseOk(response)
  const { practice } = await drainPractice(readSse(response.body as ReadableStream<Uint8Array>))
  const problemId = String(practice.id)
  expect(
    (
      await postPracticeAction(app, seeded.chatId, problemId, {
        action: 'submit',
        response: 'An answer.',
      })
    ).status,
  ).toBe(200)

  store.upsertAuthCredential('kimi-coding', {
    type: 'api_key',
    key: 'unconfirmed-kimi-console-key-0987654321',
  })
  const other = (await listSessionAccounts(session)).find(
    (account) => account.provider === 'kimi-coding' && account.key !== accountKey,
  )!
  const modelsResponse = await app.request('http://127.0.0.1/auth/models')
  const models = (await modelsResponse.json()) as {
    providers: { provider: string; models: { id: string }[] }[]
  }
  const model = models.providers.find((entry) => entry.provider === 'kimi-coding')!.models[0]!.id
  const selection = await app.request('http://127.0.0.1/auth/selection', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider: 'kimi-coding', account: other.key, model }),
  })
  expect(selection.status).toBe(204)
  const count = chats.length
  const feedback = await app.request('http://127.0.0.1/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chatId: seeded.chatId, action: 'feedback', problemId }),
  })
  expectSseOk(feedback)
  const events = readSse(feedback.body as ReadableStream<Uint8Array>)
  expect((await events.next()).value?.event).toBe('confirmation-required')
  expect(chats).toHaveLength(count)
}

describe('SIWC grounding terminal (#97)', () => {
  it('marks SIWC groundingEligible false on subscription_sharing_user_not_eligible', async () => {
    await caseSiwcTerminalMark()
  })

  it('keeps groundingEligible false after credential store reopen', async () => {
    await caseSiwcTerminalSurvivesReopen()
  })
})

describe('practice continuity with Project goal (#89)', () => {
  it('keeps practice excerpt and Project goal on provider turns; hides solution while active', async () => {
    await casePracticeContinuity()
  })
})

describe('solution passage withhold (#98)', () => {
  it('omits solution passages from provider payloads while active/left and restores after submit', async () => {
    await caseWithholdUntilSubmit()
  })

  it('requires consent for source-backed feedback even without matching excerpts', async () => {
    await caseFeedbackRequiresConsentWithoutMatchingExcerpt()
  })

  it('grounds practice action via Project goal and restores after reveal', async () => {
    await caseWithholdUntilReveal()
  })
})
