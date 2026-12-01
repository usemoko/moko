import type { LearningStore } from '@moko/learning'
import type { Hono } from 'hono'
import { expect } from 'vite-plus/test'

import {
  ATTR,
  drainRefresh,
  getFocus,
  mockAnthropicApi,
  refreshFocus,
  refreshJson,
  seedProblem,
} from './focus-helpers'
import type { DrainResult, FocusGetResult } from './focus-helpers'
import { expectSseOk } from './sse'

/**
 * Valid refresh then invalid keep scenario.
 *
 * @param {object} input - scenario args
 * @returns {Promise<object>} results for assertions
 */
async function runValidThenInvalidRefresh(input: {
  app: Hono
  chatId: string
  attemptId: string
}): Promise<{
  attemptId: string
  priorGeneratedAt: number | null | undefined
  afterBad: FocusGetResult
  afterValid: FocusGetResult
}> {
  const { app, chatId, attemptId } = input
  await refreshJson(app, chatId, {
    claims: [{ text: 'Solved 3+4 independently.', attemptIds: [attemptId] }],
    nextStep: { kind: 'fresh-problem', text: 'Try a nearby sum.' },
  })
  const afterValid = await getFocus(app, chatId)
  await refreshJson(app, chatId, {
    claims: [
      { text: 'You are at 80% mastery.', attemptIds: [attemptId] },
      { text: 'Uncited competence.', attemptIds: ['99999999-9999-4999-8999-999999999999'] },
    ],
    nextStep: { kind: 'continue', text: 'wrong kind for this state' },
  })
  return {
    attemptId,
    priorGeneratedAt: afterValid.focus?.generatedAt,
    afterBad: await getFocus(app, chatId),
    afterValid,
  }
}

/**
 * Skip then forced fresh-problem scenario.
 *
 * @param {object} input - scenario args
 * @returns {Promise<object>} results for assertions
 */
async function runSkipThenForcedFresh(input: {
  app: Hono
  learning: LearningStore
  chatId: string
  problemId: string
}): Promise<{ forced: DrainResult; afterForced: FocusGetResult }> {
  const { app, learning, chatId, problemId } = input
  seedProblem(learning, chatId, { id: problemId, statement: 'Limit of sinx/x' })
  expect(learning.practiceAction(chatId, problemId, { action: 'skip' })?.status).toBe('skipped')
  await refreshJson(app, chatId, {
    claims: [],
    nextStep: { kind: 'continue', text: 'Return when you want a new problem.' },
  })
  const forced = await refreshJson(app, chatId, {
    claims: [],
    nextStep: { kind: 'fresh-problem', text: 'Do another limit problem.' },
  })
  return { forced, afterForced: await getFocus(app, chatId) }
}

/**
 * Sticking-point then explicit-request priority scenario.
 *
 * @param {object} input - scenario args
 * @returns {Promise<object>} results for assertions
 */
async function runStickingThenExplicit(input: {
  app: Hono
  learning: LearningStore
  chatId: string
}): Promise<{ stuck: FocusGetResult; asked: FocusGetResult }> {
  const { app, learning, chatId } = input
  const problemId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  seedProblem(learning, chatId, { id: problemId, statement: 'Open problem stays' })
  learning.practiceAction(chatId, problemId, { action: 'leave', draft: 'partial' })
  learning.commitTurn(chatId, "I'm stuck on the substitution", {
    ...ATTR,
    text: 'Which part is blocking you?',
  })
  await refreshJson(app, chatId, {
    claims: [],
    nextStep: { kind: 'sticking-point', text: 'Untangle the substitution before resuming.' },
  })
  const stuck = await getFocus(app, chatId)
  learning.commitTurn(chatId, 'What should I do next?', {
    ...ATTR,
    text: 'You asked for a next step.',
  })
  await refreshJson(app, chatId, {
    claims: [],
    nextStep: { kind: 'explicit-request', text: 'Here is the step you asked for.' },
  })
  return { stuck, asked: await getFocus(app, chatId) }
}

/**
 * Offline keep after provider failure scenario.
 *
 * @param {object} input - scenario args
 * @returns {Promise<FocusGetResult>} focus after failure
 */
async function runOfflineKeepAfterFailure(input: {
  app: Hono
  chatId: string
  attemptId: string
}): Promise<FocusGetResult> {
  const { app, chatId, attemptId } = input
  await refreshJson(app, chatId, {
    claims: [{ text: 'Completed offline keep.', attemptIds: [attemptId] }],
    nextStep: { kind: 'fresh-problem', text: 'A fresh variation.' },
  })
  mockAnthropicApi({
    messages: () => {
      throw new Error('network down')
    },
  })
  const fail = await refreshFocus(app, chatId)
  expectSseOk(fail.response)
  await drainRefresh(fail.events)
  return getFocus(app, chatId)
}

export {
  runOfflineKeepAfterFailure,
  runSkipThenForcedFresh,
  runStickingThenExplicit,
  runValidThenInvalidRefresh,
}
