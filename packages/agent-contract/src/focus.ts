/* oxlint-disable no-redeclare -- arktype schema const + inferred type share export names */
import { type } from 'arktype'

import { ChatId, EpochMs, NonBlankString, ProjectId } from './index.js'

/** Local activity summary kinds for where the learner left off. */
const FocusActivityKind = type(
  "'empty' | 'explanation' | 'unfinished-problem' | 'skip' | 'reveal' | 'attempt'",
)
type FocusActivityKind = typeof FocusActivityKind.infer

const FocusActivity = type({
  '+': 'reject',
  kind: FocusActivityKind,
  text: 'string',
  createdAt: EpochMs,
})
type FocusActivity = typeof FocusActivity.infer

const FocusClaim = type({
  '+': 'reject',
  text: NonBlankString,
  attemptIds: type('string.uuid').array(),
  /** Ambiguous evidence — show as uncertainty, not a misconception. */
  'uncertain?': 'boolean',
})
type FocusClaim = typeof FocusClaim.infer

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

const ProjectFocusNextStep = type({
  '+': 'reject',
  kind: "'resume'",
  text: NonBlankString,
  chatId: ChatId,
}).or(
  type({
    '+': 'reject',
    kind: "'explicit-request' | 'sticking-point' | 'fresh-problem' | 'continue'",
    text: NonBlankString,
  }),
)
type ProjectFocusNextStep = typeof ProjectFocusNextStep.infer

const FocusRecap = type({
  '+': 'reject',
  chatId: ChatId,
  activity: FocusActivity,
  claims: FocusClaim.array(),
  nextStep: FocusNextStep.or(type.null),
  generatedAt: EpochMs.or(type.null),
})
type FocusRecap = typeof FocusRecap.infer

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
  'uncertain?': 'boolean',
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

const ProjectFocusWork = type("'independent' | 'assisted'")
type ProjectFocusWork = typeof ProjectFocusWork.infer

const ProjectFocusRole = type("'progress' | 'groundwork' | 'uncertainty'")
type ProjectFocusRole = typeof ProjectFocusRole.infer

/** Project-scope claim: cites attempts across chats; labels work + role. */
const ProjectFocusClaim = type({
  '+': 'reject',
  text: NonBlankString,
  attemptIds: type('string.uuid').array(),
  work: ProjectFocusWork,
  role: ProjectFocusRole,
  'uncertain?': 'boolean',
  'reuseOrigins?': type({
    '+': 'reject',
    attemptId: type('string.uuid'),
    projectId: ProjectId,
    projectLabel: NonBlankString,
  }).array(),
})
type ProjectFocusClaim = typeof ProjectFocusClaim.infer

const ProjectFocusRecap = type({
  '+': 'reject',
  projectId: ProjectId,
  goal: NonBlankString,
  activity: FocusActivity,
  claims: ProjectFocusClaim.array(),
  nextStep: ProjectFocusNextStep.or(type.null),
  generatedAt: EpochMs.or(type.null),
})
type ProjectFocusRecap = typeof ProjectFocusRecap.infer

const ProjectFocusResponse = type({
  '+': 'reject',
  focus: ProjectFocusRecap,
})
type ProjectFocusResponse = typeof ProjectFocusResponse.infer

const ProjectFocusModelClaim = type({
  text: 'string',
  attemptIds: 'unknown[]',
  work: 'string',
  role: 'string',
  'directlyTestsGoal?': 'boolean',
  'uncertain?': 'boolean',
})
type ProjectFocusModelClaim = typeof ProjectFocusModelClaim.infer

const ProjectFocusModelOutput = type({
  claims: 'unknown[]',
  'nextStep?': FocusModelNextStep.or(type.null),
})
type ProjectFocusModelOutput = typeof ProjectFocusModelOutput.infer

const FocusFeedbackCorrection = type({
  '+': 'reject',
  id: type('string.uuid'),
  text: NonBlankString,
  provider: NonBlankString,
  account: NonBlankString,
  model: NonBlankString,
  createdAt: EpochMs,
})
type FocusFeedbackCorrection = typeof FocusFeedbackCorrection.infer

const FocusAttemptInspect = type({
  '+': 'reject',
  attemptId: type('string.uuid'),
  problemId: type('string.uuid'),
  statement: NonBlankString,
  response: NonBlankString,
  classification: "'independent' | 'assisted'",
  help: type({
    kind: "'hint' | 'clarification'",
    text: 'string',
    createdAt: EpochMs,
  }).array(),
  feedback: type({
    text: NonBlankString,
    provider: NonBlankString,
    account: NonBlankString,
    model: NonBlankString,
  }).or(type.null),
  corrections: FocusFeedbackCorrection.array(),
})
type FocusAttemptInspect = typeof FocusAttemptInspect.infer

const FocusAttemptInspectResponse = type({
  '+': 'reject',
  attempt: FocusAttemptInspect,
})
type FocusAttemptInspectResponse = typeof FocusAttemptInspectResponse.infer

const FocusAttemptParams = type({
  chatId: ChatId,
  attemptId: type('string.uuid'),
})
type FocusAttemptParams = typeof FocusAttemptParams.infer
export {
  FocusActivity,
  FocusActivityKind,
  FocusAttemptInspect,
  FocusAttemptInspectResponse,
  FocusAttemptParams,
  FocusClaim,
  FocusFeedbackCorrection,
  FocusModelClaim,
  FocusModelNextStep,
  FocusModelOutput,
  FocusNextStep,
  FocusNextStepKind,
  FocusRecap,
  FocusResponse,
  ProjectFocusClaim,
  ProjectFocusModelClaim,
  ProjectFocusModelOutput,
  ProjectFocusNextStep,
  ProjectFocusRecap,
  ProjectFocusResponse,
  ProjectFocusRole,
  ProjectFocusWork,
}

export { ChatIdParams, ProjectIdParams } from './index.js'
