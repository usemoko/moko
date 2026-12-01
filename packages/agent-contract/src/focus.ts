/* oxlint-disable no-redeclare -- arktype schema const + inferred type share export names */
import { type } from 'arktype'

/**
 * Shared arktype contract for Standalone Focus recap HTTP (#90).
 * Consumed by the sidecar (validation) and the gui (typed client).
 */
import { ChatId, EpochMs, NonBlankString } from './index.js'

/** Local activity summary kinds for where the learner left off. */
const FocusActivityKind = type(
  "'empty' | 'explanation' | 'unfinished-problem' | 'skip' | 'reveal' | 'attempt'",
)
type FocusActivityKind = typeof FocusActivityKind.infer

/** Dated local activity on a Standalone Focus scope. */
const FocusActivity = type({
  '+': 'reject',
  kind: FocusActivityKind,
  text: 'string',
  createdAt: EpochMs,
})
type FocusActivity = typeof FocusActivity.infer

/** Model claim that must cite in-scope attempt ids after sidecar filtering. */
const FocusClaim = type({
  '+': 'reject',
  text: NonBlankString,
  attemptIds: type('string.uuid').array(),
})
type FocusClaim = typeof FocusClaim.infer

/** Optional single next step kinds (priority chosen locally, text from model). */
const FocusNextStepKind = type(
  "'explicit-request' | 'sticking-point' | 'resume' | 'fresh-problem' | 'continue'",
)
type FocusNextStepKind = typeof FocusNextStepKind.infer

const FocusNextStep = type({
  '+': 'reject',
  kind: FocusNextStepKind,
  text: NonBlankString,
})
type FocusNextStep = typeof FocusNextStep.infer

/** Stored + local Focus recap for one Standalone chat. */
const FocusRecap = type({
  '+': 'reject',
  chatId: ChatId,
  activity: FocusActivity,
  claims: FocusClaim.array(),
  nextStep: FocusNextStep.or(type.null),
  generatedAt: EpochMs.or(type.null),
})
type FocusRecap = typeof FocusRecap.infer

/** GET /chats/:chatId/focus response envelope. */
const FocusResponse = type({
  '+': 'reject',
  focus: FocusRecap,
})
type FocusResponse = typeof FocusResponse.infer

/**
 * Loose model JSON for Focus refresh. Sidecar filters claims and enforces
 * the required next-step kind after parse; blank/forbidden text is dropped.
 */
const FocusModelClaim = type({
  text: 'string',
  attemptIds: 'unknown[]',
})
type FocusModelClaim = typeof FocusModelClaim.infer

const FocusModelNextStep = type({
  kind: FocusNextStepKind,
  text: 'string',
})
type FocusModelNextStep = typeof FocusModelNextStep.infer

const FocusModelOutput = type({
  claims: 'unknown[]',
  'nextStep?': FocusModelNextStep.or(type.null),
})
type FocusModelOutput = typeof FocusModelOutput.infer

export {
  FocusActivity,
  FocusActivityKind,
  FocusClaim,
  FocusModelClaim,
  FocusModelNextStep,
  FocusModelOutput,
  FocusNextStep,
  FocusNextStepKind,
  FocusRecap,
  FocusResponse,
}

export { ChatIdParams } from './index.js'
