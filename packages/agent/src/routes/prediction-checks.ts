import { arktypeValidator } from '@hono/arktype-validator'
import { ChatIdParams } from '@moko/agent-contract'
import {
  PredictionBody,
  PredictionCheckParams,
  PredictionCheckResponse,
} from '@moko/agent-contract/prediction-checks'
import type { LearningStore } from '@moko/learning'

import type { PracticeRunner } from '../runner/practice-tests.js'
import { runSnippet } from '../runner/snippet-runner.js'
import { checked, factory, failOnInvalid, normalizeJsonBody } from './shared.js'

const CONFLICTS = {
  settled: 'this prediction check is no longer open',
  'already-predicted': 'a prediction was already recorded',
  'not-predicted': 'record a prediction before running the snippet',
} as const

function createPredictionCheckHandlers(learning: LearningStore, runner: PracticeRunner) {
  const running = new Set<number>()

  function respond(chatId: string, checkId: number) {
    return checked(PredictionCheckResponse, {
      check: learning.predictions.read(chatId, checkId) ?? null,
      setupComplete: runner.isComplete(),
    })
  }

  async function runAndRecord(chatId: string, checkId: number) {
    const check = learning.predictions.read(chatId, checkId)
    if (check === undefined) return 'unknown' as const
    if (running.has(checkId)) return 'running' as const
    running.add(checkId)
    try {
      const run = await runSnippet(runner, check)
      return learning.predictions.recordRun(chatId, checkId, run)
    } finally {
      running.delete(checkId)
    }
  }

  return {
    latest: factory.createHandlers(arktypeValidator('param', ChatIdParams, failOnInvalid), (c) => {
      const { chatId } = c.req.valid('param')
      return c.json(
        checked(PredictionCheckResponse, {
          check: learning.predictions.latest(chatId) ?? null,
          setupComplete: runner.isComplete(),
        }),
      )
    }),

    predict: factory.createHandlers(
      normalizeJsonBody,
      arktypeValidator('param', PredictionCheckParams, failOnInvalid),
      arktypeValidator('json', PredictionBody, failOnInvalid),
      async (c) => {
        const { chatId, checkId: rawId } = c.req.valid('param')
        const checkId = Number(rawId)
        const recorded = learning.predictions.recordPrediction(
          chatId,
          checkId,
          c.req.valid('json').prediction,
        )
        if (recorded === 'unknown') {
          return c.json({ error: `no prediction check: ${rawId}` }, 404)
        }
        if (recorded !== 'recorded') return c.json({ error: CONFLICTS[recorded] }, 409)
        await runAndRecord(chatId, checkId)
        return c.json(respond(chatId, checkId), 200)
      },
    ),

    run: factory.createHandlers(
      arktypeValidator('param', PredictionCheckParams, failOnInvalid),
      async (c) => {
        const { chatId, checkId: rawId } = c.req.valid('param')
        const checkId = Number(rawId)
        const result = await runAndRecord(chatId, checkId)
        if (result === 'unknown') {
          return c.json({ error: `no prediction check: ${rawId}` }, 404)
        }
        if (result === 'running') {
          return c.json({ error: 'the snippet is already running' }, 409)
        }
        if (result !== 'recorded') return c.json({ error: CONFLICTS[result] }, 409)
        return c.json(respond(chatId, checkId), 200)
      },
    ),
  }
}

export { createPredictionCheckHandlers }
