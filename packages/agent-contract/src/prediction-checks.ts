import { type } from 'arktype'

import { ToolchainLanguage } from './execution-setup.js'

const PredictionRunStatus = type("'completed' | 'timed_out' | 'unavailable'")
type PredictionRunStatus = typeof PredictionRunStatus.infer

const NEVER_FINISHES = 'It never finishes'
const SNIPPET_TIME_LIMIT_SECONDS = 5

const PredictionCheckOutcome = type("'pending' | 'answered' | 'missed' | 'skipped'")
type PredictionCheckOutcome = typeof PredictionCheckOutcome.infer

const PredictionRun = type({
  '+': 'reject',
  status: PredictionRunStatus,
  output: 'string',
  exitCode: 'number.integer | null',
  ranAt: 'number.integer >= 0',
})
type PredictionRun = typeof PredictionRun.infer

const PredictionCheck = type({
  '+': 'reject',
  id: 'number.integer > 0',
  question: 'string',
  language: ToolchainLanguage,
  code: 'string > 0',
  outcome: PredictionCheckOutcome,
  'prediction?': 'string',
  'run?': PredictionRun,
})
type PredictionCheck = typeof PredictionCheck.infer

const PredictionCheckParams = type({ chatId: 'string.uuid', checkId: /^[1-9][0-9]*$/ })
type PredictionCheckParams = typeof PredictionCheckParams.infer

const PredictionBody = type({ prediction: 'string <= 4000' })
type PredictionBody = typeof PredictionBody.infer

const PredictionCheckResponse = type({
  '+': 'reject',
  check: PredictionCheck.or('null'),
  setupComplete: 'boolean',
})
type PredictionCheckResponse = typeof PredictionCheckResponse.infer

export {
  NEVER_FINISHES,
  SNIPPET_TIME_LIMIT_SECONDS,
  PredictionBody,
  PredictionCheck,
  PredictionCheckOutcome,
  PredictionCheckParams,
  PredictionCheckResponse,
  PredictionRun,
  PredictionRunStatus,
}
