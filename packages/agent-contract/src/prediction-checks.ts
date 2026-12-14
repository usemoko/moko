import { type } from 'arktype'

import { ToolchainLanguage } from './execution-setup.js'
import { lazy } from './lazy.js'

const PredictionRunStatus = lazy(() => type("'completed' | 'timed_out' | 'unavailable'"))
type PredictionRunStatus = typeof PredictionRunStatus.infer

const NEVER_FINISHES = 'It never finishes'
const SNIPPET_TIME_LIMIT_SECONDS = 5

const PredictionCheckOutcome = lazy(() => type("'pending' | 'answered' | 'missed' | 'skipped'"))
type PredictionCheckOutcome = typeof PredictionCheckOutcome.infer

const PredictionRun = lazy(() =>
  type({
    '+': 'reject',
    status: PredictionRunStatus,
    output: 'string',
    exitCode: 'number.integer | null',
    ranAt: 'number.integer >= 0',
  }),
)
type PredictionRun = typeof PredictionRun.infer

const PredictionCheck = lazy(() =>
  type({
    '+': 'reject',
    id: 'number.integer > 0',
    question: 'string',
    language: ToolchainLanguage,
    code: 'string > 0',
    outcome: PredictionCheckOutcome,
    'prediction?': 'string',
    'run?': PredictionRun,
  }),
)
type PredictionCheck = typeof PredictionCheck.infer

const PredictionCheckParams = lazy(() => type({ chatId: 'string.uuid', checkId: /^[1-9][0-9]*$/ }))
type PredictionCheckParams = typeof PredictionCheckParams.infer

const PredictionBody = lazy(() => type({ prediction: 'string <= 4000' }))
type PredictionBody = typeof PredictionBody.infer

const PredictionCheckResponse = lazy(() =>
  type({
    '+': 'reject',
    check: PredictionCheck.or('null'),
    setupComplete: 'boolean',
  }),
)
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
