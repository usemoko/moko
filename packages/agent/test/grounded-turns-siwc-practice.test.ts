/**
 * SIWC terminal grounding mark + #89 practice continuity at the HTTP seam.
 */

import { describe, expect, it } from 'vite-plus/test'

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
import { expectDelta, expectDoneText, expectError, expectSseOk } from './sse'

const HELP_FALLBACK =
  'I can clarify what the problem asks, offer a hint you can accept above the chat, or note if a solution was given away. Ask about the problem when you are ready.'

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
        id: 'prob_ground_1',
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
