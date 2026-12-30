/* oxlint-disable no-redeclare -- arktype schema const + inferred type share export names */
import { type } from 'arktype'

import {
  AttemptOutcome,
  ChatId,
  EpochMs,
  MilestoneStatus,
  NonBlankString,
  ProjectId,
  StepKind,
  StepState,
} from './index.js'
import { lazy } from './lazy.js'

const FocusActivityKind = lazy(() =>
  type("'empty' | 'explanation' | 'unfinished-problem' | 'skip' | 'reveal' | 'attempt'"),
)
type FocusActivityKind = typeof FocusActivityKind.infer

const FocusActivityExchange = lazy(() =>
  type({
    '+': 'reject',
    'user?': 'string',
    'reply?': 'string',
  }),
)
type FocusActivityExchange = typeof FocusActivityExchange.infer

const FocusActivity = lazy(() =>
  type({
    '+': 'reject',
    kind: FocusActivityKind,
    text: 'string',
    createdAt: EpochMs,
    'exchange?': FocusActivityExchange,
    'chatId?': ChatId,
  }),
)
type FocusActivity = typeof FocusActivity.infer

const FocusClaim = lazy(() =>
  type({
    '+': 'reject',
    text: NonBlankString,
    attemptIds: type('string.uuid').array(),
    'uncertain?': 'boolean',
  }),
)
type FocusClaim = typeof FocusClaim.infer

const FocusNextStepKind = lazy(() =>
  type("'explicit-request' | 'sticking-point' | 'resume' | 'fresh-problem' | 'continue'"),
)
type FocusNextStepKind = typeof FocusNextStepKind.infer

const FocusNextStep = lazy(() =>
  type({
    '+': 'reject',
    kind: FocusNextStepKind,
    text: NonBlankString,
  }),
)
type FocusNextStep = typeof FocusNextStep.infer

const ProjectFocusNextStep = lazy(() =>
  type({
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
  ),
)
type ProjectFocusNextStep = typeof ProjectFocusNextStep.infer

const FocusReturnOffer = lazy(() =>
  type({
    '+': 'reject',
    tag: NonBlankString,
    attemptIds: type('string.uuid').array(),
  }),
)
type FocusReturnOffer = typeof FocusReturnOffer.infer

const FocusRecap = lazy(() =>
  type({
    '+': 'reject',
    chatId: ChatId,
    activity: FocusActivity,
    claims: FocusClaim.array(),
    nextStep: FocusNextStep.or(type.null),
    'returnOffers?': FocusReturnOffer.array(),
    generatedAt: EpochMs.or(type.null),
  }),
)
type FocusRecap = typeof FocusRecap.infer

const FocusResponse = lazy(() =>
  type({
    '+': 'reject',
    focus: FocusRecap,
  }),
)
type FocusResponse = typeof FocusResponse.infer

const FocusModelClaim = lazy(() =>
  type({
    text: 'string',
    attemptIds: 'unknown[]',
    'uncertain?': 'boolean',
  }),
)
type FocusModelClaim = typeof FocusModelClaim.infer

const FocusModelNextStep = lazy(() =>
  type({
    kind: FocusNextStepKind,
    text: 'string',
  }),
)
type FocusModelNextStep = typeof FocusModelNextStep.infer

const FocusModelOutput = lazy(() =>
  type({
    claims: 'unknown[]',
    'nextStep?': FocusModelNextStep.or(type.null),
  }),
)
type FocusModelOutput = typeof FocusModelOutput.infer

const ProjectFocusWork = lazy(() => type("'independent' | 'assisted'"))
type ProjectFocusWork = typeof ProjectFocusWork.infer

const ProjectFocusRole = lazy(() => type("'progress' | 'groundwork' | 'uncertainty'"))
type ProjectFocusRole = typeof ProjectFocusRole.infer

const ProjectFocusClaim = lazy(() =>
  type({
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
  }),
)
type ProjectFocusClaim = typeof ProjectFocusClaim.infer

const FocusGraphStep = lazy(() =>
  type({
    '+': 'reject',
    id: NonBlankString,
    kind: StepKind,
    text: NonBlankString,
    state: StepState,
    'stage?': NonBlankString,
  }),
)
type FocusGraphStep = typeof FocusGraphStep.infer

const FocusGraphSuggestedNext = lazy(() =>
  type({
    '+': 'reject',
    id: NonBlankString,
    outcome: NonBlankString,
    conceptTags: NonBlankString.array(),
    steps: FocusGraphStep.array(),
  }),
)
type FocusGraphSuggestedNext = typeof FocusGraphSuggestedNext.infer

const FocusGraphMilestone = lazy(() =>
  type({
    '+': 'reject',
    id: NonBlankString,
    outcome: NonBlankString,
    conceptTags: NonBlankString.array(),
    status: MilestoneStatus,
  }),
)
type FocusGraphMilestone = typeof FocusGraphMilestone.infer

const FocusGraph = lazy(() =>
  type({
    '+': 'reject',
    suggestedNext: FocusGraphSuggestedNext,
    available: FocusGraphMilestone.array(),
    milestones: FocusGraphMilestone.array(),
  }),
)
type FocusGraph = typeof FocusGraph.infer

const ProjectFocusRecap = lazy(() =>
  type({
    '+': 'reject',
    projectId: ProjectId,
    goal: NonBlankString,
    activity: FocusActivity,
    claims: ProjectFocusClaim.array(),
    nextStep: ProjectFocusNextStep.or(type.null),
    'graph?': FocusGraph,
    'sinceLastTime?': NonBlankString,
    'returnOffers?': FocusReturnOffer.array(),
    generatedAt: EpochMs.or(type.null),
  }),
)
type ProjectFocusRecap = typeof ProjectFocusRecap.infer

const ProjectFocusResponse = lazy(() =>
  type({
    '+': 'reject',
    focus: ProjectFocusRecap,
  }),
)
type ProjectFocusResponse = typeof ProjectFocusResponse.infer

const ProjectFocusModelClaim = lazy(() =>
  type({
    text: 'string',
    attemptIds: 'unknown[]',
    work: 'string',
    role: 'string',
    'directlyTestsGoal?': 'boolean',
    'uncertain?': 'boolean',
  }),
)
type ProjectFocusModelClaim = typeof ProjectFocusModelClaim.infer

const ProjectFocusModelOutput = lazy(() =>
  type({
    claims: 'unknown[]',
    'nextStep?': FocusModelNextStep.or(type.null),
  }),
)
type ProjectFocusModelOutput = typeof ProjectFocusModelOutput.infer

const FocusFeedbackCorrection = lazy(() =>
  type({
    '+': 'reject',
    id: type('string.uuid'),
    text: NonBlankString,
    provider: NonBlankString,
    account: NonBlankString,
    model: NonBlankString,
    createdAt: EpochMs,
    'outcome?': AttemptOutcome,
    'misconception?': NonBlankString,
  }),
)
type FocusFeedbackCorrection = typeof FocusFeedbackCorrection.infer

const FocusAttemptInspect = lazy(() =>
  type({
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
      'outcome?': AttemptOutcome,
      'misconception?': NonBlankString,
    }).or(type.null),
    corrections: FocusFeedbackCorrection.array(),
  }),
)
type FocusAttemptInspect = typeof FocusAttemptInspect.infer

const FocusAttemptInspectResponse = lazy(() =>
  type({
    '+': 'reject',
    attempt: FocusAttemptInspect,
  }),
)
type FocusAttemptInspectResponse = typeof FocusAttemptInspectResponse.infer

const FocusAttemptParams = lazy(() =>
  type({
    chatId: ChatId,
    attemptId: type('string.uuid'),
  }),
)
type FocusAttemptParams = typeof FocusAttemptParams.infer
export {
  FocusActivity,
  FocusActivityExchange,
  FocusActivityKind,
  FocusAttemptInspect,
  FocusAttemptInspectResponse,
  FocusAttemptParams,
  FocusClaim,
  FocusFeedbackCorrection,
  FocusGraph,
  FocusGraphMilestone,
  FocusGraphStep,
  FocusGraphSuggestedNext,
  FocusModelClaim,
  FocusModelNextStep,
  FocusModelOutput,
  FocusNextStep,
  FocusNextStepKind,
  FocusRecap,
  FocusResponse,
  FocusReturnOffer,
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
