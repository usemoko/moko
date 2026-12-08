import { randomUUID } from 'node:crypto'

import type {
  ChatDetail,
  GroundingConfirmationBody,
  PracticeAction,
  PracticeProblem,
} from '@moko/agent-contract'
import type { ProjectFocusResponse } from '@moko/agent-contract/focus'
import { describe, expect, it } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import { keyFingerprint } from './accounts/harness'
import { assistantReply, mockAnthropicApi, sseResponse, startChatStream } from './chat/helpers'
import { drainRefresh, JSON_NULL, seedProblem } from './focus-helpers'
import {
  createProjectChat,
  harness,
  KIMI,
  pinSelection,
  seedPdfSource,
} from './grounded-turns-harness'
import type { Harness } from './grounded-turns-harness'
import { mockKimiChatJson, streamExpectReply } from './grounded-turns-mocks'
import { postJson } from './helpers'
import { expectEvent, expectSseOk, readSse } from './sse'
import type { SseEvent } from './sse'

const GOAL = 'Diagnose stale reads'
const ORIGIN_TITLE = 'Original Title'
const DIRECT_PROBLEM = 'Diagnose stale reads after a replica lags'
const DIRECT_RESPONSE = 'The follower returned version 8 after the leader committed version 9.'
const PARTIAL_PROBLEM = 'Define a stale value in a cache'
const PARTIAL_RESPONSE = 'The cached value lags the current value.'
const HINT = 'Compare the two replica versions.'
const FEEDBACK = 'Good diagnosis: distinguish replica lag from a lost write.'
const PRIVATE_TRANSCRIPT = 'PRIVATE_ORIGIN_TRANSCRIPT'
const PRIVATE_ATTRIBUTION = 'private-origin-account@example.com'
const PRIVATE_SOLUTION = 'PRIVATE_PREPARED_SOLUTION'
const PRIVATE_SOURCE = 'PRIVATE_ORIGIN_SOURCE about stale reads'
const PRIVATE_DRAFT = 'PRIVATE_UNSUBMITTED_DRAFT'
const IRRELEVANT_RESPONSE = 'NO_MATCH_ORCHIDS'
const ATTRIBUTION = {
  provider: 'anthropic',
  account: PRIVATE_ATTRIBUTION,
  model: 'claude-sonnet-5-5',
}

interface OriginFixture {
  projectId: string
  chatId: string
  directId: string
  partialId: string
}

async function practiceAction(
  app: AgentApp,
  chatId: string,
  problemId: string,
  action: PracticeAction,
): Promise<PracticeProblem> {
  const response = await postJson(app, `/chats/${chatId}/practice/${problemId}`, action)
  expect(response.status).toBe(200)
  return (await response.json()) as PracticeProblem
}

async function seedOrigin({ app, learning }: Harness): Promise<OriginFixture> {
  const origin = await createProjectChat(app, { title: ORIGIN_TITLE, goal: 'Replicate writes' })
  const directProblemId = randomUUID()
  const hintId = randomUUID()
  seedProblem(learning, origin.chatId, {
    id: directProblemId,
    statement: DIRECT_PROBLEM,
    solution: PRIVATE_SOLUTION,
  })
  expect(
    learning.commitTurn(
      origin.chatId,
      PRIVATE_TRANSCRIPT,
      { ...ATTRIBUTION, text: 'Offered a hint.' },
      [{ kind: 'hint-offered', problemId: directProblemId, id: hintId, text: HINT }],
    ),
  ).toBe(true)
  await practiceAction(app, origin.chatId, directProblemId, { action: 'accept-hint', hintId })
  const direct = await practiceAction(app, origin.chatId, directProblemId, {
    action: 'submit',
    response: DIRECT_RESPONSE,
  })
  expect(direct.attempt?.classification).toBe('assisted')
  const directId = direct.attempt!.id
  expect(
    learning.commitTurn(
      origin.chatId,
      'Please review my work.',
      { ...ATTRIBUTION, text: 'Feedback added.' },
      [{ kind: 'feedback', attemptId: directId, text: FEEDBACK }],
    ),
  ).toBe(true)

  const partialProblemId = randomUUID()
  seedProblem(learning, origin.chatId, { id: partialProblemId, statement: PARTIAL_PROBLEM })
  const partial = await practiceAction(app, origin.chatId, partialProblemId, {
    action: 'submit',
    response: PARTIAL_RESPONSE,
  })
  expect(partial.attempt?.classification).toBe('independent')

  const draftId = randomUUID()
  seedProblem(learning, origin.chatId, { id: draftId, statement: 'Diagnose stale reads again' })
  await practiceAction(app, origin.chatId, draftId, { action: 'leave', draft: PRIVATE_DRAFT })
  seedPdfSource(learning, origin.projectId, {
    name: 'Private notes from the origin',
    passages: [{ text: PRIVATE_SOURCE }],
  })
  return { ...origin, directId, partialId: partial.attempt!.id }
}

async function confirm(app: AgentApp, projectId: string, body: GroundingConfirmationBody) {
  const response = await postJson(app, `/projects/${projectId}/grounding-confirmations`, body)
  expect(response.status).toBe(204)
}

async function refreshFocus(app: AgentApp, projectId: string) {
  const response = await app.request(`http://127.0.0.1/projects/${projectId}/focus/refresh`, {
    method: 'POST',
  })
  expectSseOk(response)
  return readSse(response.body!)
}

async function expectFocusDone(app: AgentApp, projectId: string) {
  const result = await drainRefresh(await refreshFocus(app, projectId))
  expect(result.error).toBeUndefined()
  expect(result.done).toBeDefined()
}

async function expectConfirmation(events: AsyncGenerator<SseEvent>): Promise<unknown> {
  const event = await expectEvent(events, 'confirmation-required')
  expect((await events.next()).done).toBe(true)
  return JSON.parse(event.data) as unknown
}

async function readFocus(app: AgentApp, projectId: string) {
  const response = await app.request(`http://127.0.0.1/projects/${projectId}/focus`)
  expect(response.status).toBe(200)
  return ((await response.json()) as ProjectFocusResponse).focus
}

function progressClaim(attemptId: string) {
  return {
    text: 'Diagnosed the stale read with a hint.',
    attemptIds: [attemptId],
    work: 'assisted',
    role: 'progress',
  }
}

function expectScopedReuse(outbound: unknown, origin: OriginFixture) {
  const body = JSON.stringify(outbound)
  for (const allowed of [
    ORIGIN_TITLE,
    origin.projectId,
    origin.directId,
    origin.partialId,
    DIRECT_PROBLEM,
    DIRECT_RESPONSE,
    PARTIAL_PROBLEM,
    PARTIAL_RESPONSE,
    HINT,
    FEEDBACK,
  ]) {
    expect(body).toContain(allowed)
  }
  for (const excluded of [
    origin.chatId,
    PRIVATE_TRANSCRIPT,
    PRIVATE_ATTRIBUTION,
    PRIVATE_SOLUTION,
    PRIVATE_SOURCE,
    PRIVATE_DRAFT,
    'Diagnose stale reads again',
    IRRELEVANT_RESPONSE,
  ]) {
    expect(body).not.toContain(excluded)
  }
}

describe('Project attempt reuse (#99)', () => {
  it('requires separate consent for each Project, account, and data kind before sending', async () => {
    const ctx = await harness('kimi')
    const { app, learning, store } = ctx
    const first = await pinSelection(app, KIMI)
    const origin = await seedOrigin(ctx)
    const unrelated = await createProjectChat(app, { title: 'Garden Notes', goal: 'Grow orchids' })
    const unrelatedProblemId = randomUUID()
    seedProblem(learning, unrelated.chatId, { id: unrelatedProblemId, statement: 'Water orchids' })
    await practiceAction(app, unrelated.chatId, unrelatedProblemId, {
      action: 'submit',
      response: IRRELEVANT_RESPONSE,
    })
    const { projectId, chatId } = await createProjectChat(app, { goal: GOAL })
    const reply = 'Compare the versions seen by each replica.'
    const calls = mockKimiChatJson(reply)
    const chat = { app, chatId, text: GOAL }
    const blockedChat = async (id = chatId) => {
      const stream = await startChatStream(app, GOAL, id)
      expectSseOk(stream.response)
      return expectConfirmation(stream.events)
    }

    await confirm(app, projectId, { provider: KIMI, account: first.key })
    const reuseGate = {
      projectId,
      provider: KIMI,
      account: first.key,
      dataKind: 'reused-attempts',
      originProjects: [ORIGIN_TITLE],
    }
    expect(await blockedChat()).toMatchObject(reuseGate)
    expect(await expectConfirmation(await refreshFocus(app, projectId))).toMatchObject(reuseGate)
    expect(calls.chats).toHaveLength(0)

    await confirm(app, projectId, {
      provider: KIMI,
      account: first.key,
      dataKind: 'reused-attempts',
    })
    const done = await streamExpectReply({ ...chat, reply })
    expect(calls.chats).toHaveLength(1)
    expectScopedReuse(calls.chats[0], origin)
    const outbound = JSON.stringify(calls.chats[0])
    expect(outbound).not.toContain('Garden Notes')
    expect(outbound).not.toContain(unrelated.projectId)

    const separate = await createProjectChat(app, { title: 'Separate Project', goal: GOAL })
    expect(await blockedChat(separate.chatId)).toMatchObject({
      ...reuseGate,
      projectId: separate.projectId,
    })
    expect(calls.chats).toHaveLength(1)

    const secondKey = 'kimi-second-console-key-reuse-test-0123456789'
    store.upsertAuthCredential(KIMI, { type: 'api_key', key: secondKey })
    const account = keyFingerprint(secondKey)
    const selected = await postJson(app, '/auth/selection', {
      provider: KIMI,
      account,
      model: done.model,
    })
    expect(selected.status).toBe(204)
    expect(await blockedChat()).toMatchObject({ ...reuseGate, account })
    expect(calls.chats).toHaveLength(1)

    await confirm(app, projectId, { provider: KIMI, account, dataKind: 'reused-attempts' })
    seedPdfSource(learning, projectId, {
      name: 'Current Project notes',
      passages: [{ text: 'Diagnose stale reads by comparing versions across the replicas.' }],
    })
    expect(await blockedChat()).toMatchObject({
      projectId,
      provider: KIMI,
      account,
      dataKind: 'source-excerpts',
    })
    expect(calls.chats).toHaveLength(1)
  })

  it('counts only direct progress and keeps the original help and origin', async () => {
    const ctx = await harness('kimi')
    const { app, store } = ctx
    store.upsertAuthCredential('anthropic', { type: 'api_key', key: 'sk-ant-test-reuse' })
    const account = await pinSelection(app, 'anthropic')
    expect(account.groundingEligible).toBe(false)
    const origin = await seedOrigin(ctx)
    const { projectId, chatId } = await createProjectChat(app, { goal: GOAL })
    const direct = { ...progressClaim(origin.directId), directlyTestsGoal: true }
    const partial = {
      text: 'Defined a stale value in a cache.',
      attemptIds: [origin.partialId],
      work: 'independent',
      role: 'progress',
    }
    const fake = { ...direct, text: 'Invented attempt.', attemptIds: [randomUUID()] }
    const mismatch = { ...direct, text: 'Diagnosed without help.', work: 'independent' }
    const reply = 'Start by comparing replica versions.'
    const focusReply = JSON.stringify({
      claims: [direct, partial, fake, mismatch],
      nextStep: JSON_NULL,
    })
    let teachingCalls = 0
    const calls = mockAnthropicApi({
      messages: (request) => {
        if (JSON.stringify(request.body.tools ?? []).includes('propose_teaching_policy')) {
          return sseResponse(assistantReply('No policy.'))
        }
        teachingCalls += 1
        return sseResponse(assistantReply(teachingCalls === 1 ? focusReply : reply))
      },
    })
    await confirm(app, projectId, {
      provider: account.provider,
      account: account.key,
      dataKind: 'reused-attempts',
    })
    await expectFocusDone(app, projectId)
    const teaching = () =>
      calls.messages.filter(
        (request) => !JSON.stringify(request.body.tools ?? []).includes('propose_teaching_policy'),
      )
    expectScopedReuse(teaching()[0]?.body, origin)

    const { claims } = await readFocus(app, projectId)
    expect(claims.filter((claim) => claim.role === 'progress')).toEqual([
      {
        ...progressClaim(origin.directId),
        reuseOrigins: [
          { attemptId: origin.directId, projectId: origin.projectId, projectLabel: ORIGIN_TITLE },
        ],
      },
    ])
    const texts = claims.map((claim) => claim.text)
    expect(texts).not.toContain(fake.text)
    expect(texts).not.toContain(mismatch.text)
    expect(claims.flatMap((claim) => claim.attemptIds)).not.toContain(fake.attemptIds[0])

    await streamExpectReply({ app, chatId, text: GOAL, reply })
    expectScopedReuse(teaching().at(-1)?.body, origin)
  })

  it.each(['chat', 'project'])('prunes deleted %s reuse, not visible history', async (kind) => {
    const ctx = await harness('kimi')
    const { app } = ctx
    const account = await pinSelection(app, KIMI)
    const origin = await seedOrigin(ctx)
    const { projectId, chatId } = await createProjectChat(app, { goal: GOAL })
    mockKimiChatJson(
      JSON.stringify({ claims: [progressClaim(origin.directId)], nextStep: JSON_NULL }),
    )
    await confirm(app, projectId, {
      provider: KIMI,
      account: account.key,
      dataKind: 'reused-attempts',
    })
    await expectFocusDone(app, projectId)
    expect((await readFocus(app, projectId)).claims).toHaveLength(1)

    const prior = `The original attempt said: ${DIRECT_RESPONSE}`
    const beforeDelete = mockKimiChatJson(prior)
    await streamExpectReply({ app, chatId, text: GOAL, reply: prior })
    expectScopedReuse(beforeDelete.chats[0], origin)

    const path = kind === 'chat' ? `/chats/${origin.chatId}` : `/projects/${origin.projectId}`
    const deleted = await app.request(`http://127.0.0.1${path}`, { method: 'DELETE' })
    expect(deleted.status).toBe(204)
    expect((await readFocus(app, projectId)).claims).toEqual([])

    const reply = 'Try comparing a leader and a follower.'
    const afterDelete = mockKimiChatJson(reply)
    await streamExpectReply({ app, chatId, text: GOAL, reply })
    expect(afterDelete.chats).toHaveLength(1)
    const outbound = JSON.stringify(afterDelete.chats[0])
    for (const deletedEvidence of [
      ORIGIN_TITLE,
      origin.projectId,
      origin.directId,
      origin.partialId,
      DIRECT_RESPONSE,
      prior,
    ]) {
      expect(outbound).not.toContain(deletedEvidence)
    }

    const response = await app.request(`http://127.0.0.1/chats/${chatId}`)
    expect(response.status).toBe(200)
    const history = (await response.json()) as ChatDetail
    expect(history.messages).toContainEqual(
      expect.objectContaining({ role: 'assistant', text: prior }),
    )
  })
})
