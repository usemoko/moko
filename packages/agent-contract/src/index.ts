import { type } from 'arktype'

import { CodeLanguage, CodeNoteKind } from './code-notes.js'
import { lazy } from './lazy.js'
import { ProfileTeachingNote } from './learner-profile.js'
import { PracticeFormatSchema } from './practice-format.js'
import { PracticeTests } from './practice-tests.js'
import { TeachingDialId, TeachingDialLevel } from './teaching-dials.js'

const AuthType = lazy(() => type("'oauth' | 'api_key'"))
type AuthType = typeof AuthType.infer

const NonBlankString = lazy(() =>
  type('string').narrow(
    (value, ctx) =>
      value.trim().length > 0 || ctx.reject({ expected: 'a non-blank string', actual: value }),
  ),
)

const EpochMs = lazy(() => type('number.integer >= 0'))
type EpochMs = typeof EpochMs.infer

const ChatId = lazy(() => type('string.uuid'))
type ChatId = typeof ChatId.infer

const ChatDoneGroundingSource = lazy(() =>
  type({
    sourceId: 'string',
    name: 'string',
    'page?': 'number.integer >= 1',
  }),
)
type ChatDoneGroundingSource = typeof ChatDoneGroundingSource.infer

const ChatDoneGrounding = lazy(() =>
  type({
    kind: "'grounded'",
    sources: ChatDoneGroundingSource.array(),
  }).or({
    kind: "'general-help'",
    sources: ChatDoneGroundingSource.array().narrow(
      (sources, ctx) =>
        sources.length === 0 ||
        ctx.reject({
          expected: 'an empty sources array',
          actual: `${sources.length} sources`,
        }),
    ),
  }),
)
type ChatDoneGrounding = typeof ChatDoneGrounding.infer

const TeachingTurnMode = lazy(() => type("'normal' | 'problem' | 'feedback' | 'help'"))
type TeachingTurnMode = typeof TeachingTurnMode.infer

const MessageTrace = lazy(() =>
  type({
    '+': 'reject',
    constitutionVersion: 'string > 0',
    rendererVersion: 'string > 0',
    toolProtocolVersion: 'string > 0',
    policySnapshotId: 'string > 0 | null',
    mode: TeachingTurnMode,
    activeTags: 'string[]',
    profileEntryIds: 'string[]',
    attemptIds: 'string[]',
  }),
)
type MessageTrace = typeof MessageTrace.infer

const AdaptationNote = lazy(() =>
  type({
    '+': 'reject',
    id: 'string.uuid',
    tag: 'string > 0',
    dial: "'guidance' | 'hint_start'",
    from: TeachingDialLevel,
    to: TeachingDialLevel,
    reason: "'sticking-point' | 'demonstrated' | 'correction'",
    attemptIds: 'string[]',
    undone: 'boolean',
  }),
)
type AdaptationNote = typeof AdaptationNote.infer

const PolicyScopeKind = lazy(() => type("'project' | 'chat'"))
type PolicyScopeKind = typeof PolicyScopeKind.infer

const OverrideTeachingNote = lazy(() =>
  type({
    '+': 'reject',
    id: 'string.uuid',
    kind: "'override'",
    scope: PolicyScopeKind,
    dial: TeachingDialId,
    level: TeachingDialLevel,
    'tag?': 'string > 0',
    undone: 'boolean',
  }),
)
type OverrideTeachingNote = typeof OverrideTeachingNote.infer

const NoteScopeChoice = lazy(() => type("'project' | 'chat' | 'all'"))
type NoteScopeChoice = typeof NoteScopeChoice.infer

const PendingTeachingNote = lazy(() =>
  type({
    '+': 'reject',
    id: 'string.uuid',
    kind: "'pending'",
    choices: NoteScopeChoice.array().atLeastLength(1),
    text: 'string > 0',
    'dial?': TeachingDialId,
    'level?': TeachingDialLevel,
    'tag?': 'string > 0',
    undone: 'boolean',
  }),
)
type PendingTeachingNote = typeof PendingTeachingNote.infer

const NoteScopeBody = lazy(() => type({ '+': 'reject', scope: NoteScopeChoice }))
type NoteScopeBody = typeof NoteScopeBody.infer

const TeachingNote = lazy(() =>
  OverrideTeachingNote.or(ProfileTeachingNote).or(PendingTeachingNote),
)
type TeachingNote = typeof TeachingNote.infer

const TeachingConstitutionSummary = lazy(() =>
  type({
    '+': 'reject',
    version: 'string > 0',
    principles: type({ '+': 'reject', text: 'string > 0', waivable: 'boolean' }).array(),
  }),
)
type TeachingConstitutionSummary = typeof TeachingConstitutionSummary.infer

const CodeNote = lazy(() =>
  type({
    '+': 'reject',
    id: 'string > 0',
    kind: CodeNoteKind,
    fromLine: 'number.integer >= 1',
    toLine: 'number.integer >= 1',
    anchorText: 'string',
    nudge: 'string > 0',
    'why?': 'string > 0',
    'ref?': { '+': 'reject', label: 'string > 0', url: 'string > 0' },
    'dismissed?': 'true',
  }),
)
type CodeNote = typeof CodeNote.infer

const CodeVersion = lazy(() =>
  type({
    '+': 'reject',
    id: 'string.uuid',
    chatId: ChatId,
    version: 'number.integer >= 1',
    name: 'string > 0',
    language: CodeLanguage,
    text: 'string',
    createdAt: EpochMs,
    notes: CodeNote.array(),
  }),
)
type CodeVersion = typeof CodeVersion.infer

const CodeVersionParams = lazy(() => type({ chatId: ChatId, codeVersionId: 'string.uuid' }))
type CodeVersionParams = typeof CodeVersionParams.infer

const MessageAttachment = lazy(() =>
  type({
    '+': 'reject',
    name: 'string > 0',
    kind: "'text' | 'pdf'",
    text: 'string',
    'sourceId?': 'string > 0',
  }).or({
    '+': 'reject',
    name: 'string > 0',
    kind: "'code'",
    language: CodeLanguage,
    text: 'string',
    codeVersionId: 'string.uuid',
    version: 'number.integer >= 1',
  }),
)
type MessageAttachment = typeof MessageAttachment.infer

const ChatAttachmentUpload = lazy(() =>
  type({
    '+': 'reject',
    name: 'string > 0',
    kind: "'text'",
    text: 'string',
  })
    .or({
      '+': 'reject',
      name: 'string > 0',
      kind: "'pdf'",
      dataBase64: 'string > 0',
    })
    .or({
      '+': 'reject',
      name: 'string > 0',
      kind: "'code'",
      language: CodeLanguage,
      text: 'string',
    }),
)
type ChatAttachmentUpload = typeof ChatAttachmentUpload.infer

const PathPickNote = lazy(() =>
  type({
    '+': 'reject',
    id: 'string.uuid',
    milestoneId: NonBlankString,
    outcome: NonBlankString,
    undone: 'boolean',
  }),
)
type PathPickNote = typeof PathPickNote.infer

const ChatMessage = lazy(() =>
  type({
    role: "'user'",
    text: 'string',
    createdAt: EpochMs,
    'attachments?': MessageAttachment.array(),
  }).or({
    role: "'assistant'",
    text: 'string',
    createdAt: EpochMs,
    provider: 'string > 0',
    account: 'string > 0',
    model: 'string > 0',
    'grounding?': ChatDoneGrounding,
    'trace?': MessageTrace,
    'adaptations?': AdaptationNote.array(),
    'notes?': TeachingNote.array(),
    'pathPicks?': PathPickNote.array(),
    'generatedPolicy?': { '+': 'reject', snapshotId: 'string > 0' },
  }),
)
type ChatMessage = typeof ChatMessage.infer

const ChatDiscussionReference = lazy(() =>
  type({
    '+': 'reject',
    scope: "'focus' | 'project-focus'",
    claimText: NonBlankString,
    attemptIds: type('string.uuid').array(),
  }).narrow(
    (value, ctx) =>
      value.attemptIds.length > 0 ||
      ctx.reject({
        expected: 'at least one attempt id',
        actual: 'none',
        path: ['attemptIds'],
      }),
  ),
)
type ChatDiscussionReference = typeof ChatDiscussionReference.infer

const ReasoningLevel = lazy(() =>
  type("'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'"),
)
type ReasoningLevel = typeof ReasoningLevel.infer

const ChatRequest = lazy(() =>
  type({
    '+': 'reject',
    chatId: ChatId,
    text: 'string',
    'attachments?': ChatAttachmentUpload.array(),
    'grounding?': "'general-help'",
    'discussion?': ChatDiscussionReference,
    'sourceIds?': ChatId.array(),
    'reasoning?': ReasoningLevel,
    'codeFeedback?': { '+': 'reject', dismissedNoteIds: type('string > 0').array() },
  })
    .narrow(
      (value, ctx) =>
        value.text.trim() !== '' ||
        (value.attachments?.length ?? 0) > 0 ||
        ctx.reject({ expected: 'a message or an attachment', actual: 'neither', path: ['text'] }),
    )
    .or({
      '+': 'reject',
      chatId: ChatId,
      action: "'practice'",
      'grounding?': "'general-help'",
    })
    .or({
      '+': 'reject',
      chatId: ChatId,
      action: "'feedback'",
      problemId: ChatId,
      'grounding?': "'general-help'",
    })
    .or({
      '+': 'reject',
      chatId: ChatId,
      action: "'plan' | 'prediction-check'",
      'grounding?': "'general-help'",
    }),
)
type ChatRequest = typeof ChatRequest.infer

const ChatIdParams = lazy(() => type({ chatId: ChatId }))
type ChatIdParams = typeof ChatIdParams.infer

const ProjectId = lazy(() => type('string.uuid'))
type ProjectId = typeof ProjectId.infer

const ProjectIdParams = lazy(() => type({ projectId: ProjectId }))
type ProjectIdParams = typeof ProjectIdParams.infer

const ChatSummary = lazy(() =>
  type({
    id: ChatId,
    title: 'string',
    createdAt: EpochMs,
    'lastActivityAt?': EpochMs,
    'projectId?': ProjectId,
    'milestoneId?': NonBlankString,
    'thread?': NonBlankString,
  }),
)
type ChatSummary = typeof ChatSummary.infer

const ChatMoveRequest = lazy(() => type({ projectId: ProjectId.or(type.null) }))
type ChatMoveRequest = typeof ChatMoveRequest.infer

const ChatMilestoneRequest = lazy(() => type({ milestoneId: NonBlankString.or(type.null) }))
type ChatMilestoneRequest = typeof ChatMilestoneRequest.infer

const ChatThreadRequest = lazy(() => type({ thread: NonBlankString.or(type.null) }))
type ChatThreadRequest = typeof ChatThreadRequest.infer

const ProjectChatCreateRequest = lazy(() => type({ 'milestoneId?': NonBlankString }).or(type.null))
type ProjectChatCreateRequest = typeof ProjectChatCreateRequest.infer

const ChatListResponse = lazy(() => type({ chats: ChatSummary.array() }))
type ChatListResponse = typeof ChatListResponse.infer

const ChatLearningState = lazy(() =>
  type({
    pendingCheck: 'boolean',
    skippedChecks: 'number.integer >= 0',
  }),
)
type ChatLearningState = typeof ChatLearningState.infer

const ChatDetail = lazy(() =>
  type({
    chat: ChatSummary,
    messages: ChatMessage.array(),
    'learning?': ChatLearningState,
  }),
)
type ChatDetail = typeof ChatDetail.infer

const LoginBody = lazy(() =>
  type({
    provider: 'string > 0',
    'type?': AuthType,
  }),
)
type LoginBody = typeof LoginBody.infer

const LogoutBody = lazy(() => type({ provider: 'string > 0' }))
type LogoutBody = typeof LogoutBody.infer

const PasteBody = lazy(() => type({ input: NonBlankString }))
type PasteBody = typeof PasteBody.infer

const SelectBody = lazy(() => type({ option: NonBlankString }))
type SelectBody = typeof SelectBody.infer

const CancelBody = lazy(() => type('unknown'))
type CancelBody = typeof CancelBody.infer

const DeleteAccountBody = lazy(() => type({ provider: 'string > 0', account: 'string > 0' }))
type DeleteAccountBody = typeof DeleteAccountBody.infer

const GroundingConfirmationBody = lazy(() =>
  type({
    provider: 'string > 0',
    account: 'string > 0',
    'dataKind?': "'source-excerpts' | 'reused-attempts'",
  }),
)
type GroundingConfirmationBody = typeof GroundingConfirmationBody.infer

const ChatSharingSettings = lazy(() => type({ '+': 'reject', enabled: 'boolean' }))
type ChatSharingSettings = typeof ChatSharingSettings.infer

const ChatSharingUpdate = ChatSharingSettings
type ChatSharingUpdate = typeof ChatSharingUpdate.infer

const ActiveModelSelection = lazy(() =>
  type({
    provider: 'string > 0',
    account: 'string > 0',
    model: 'string > 0',
  }),
)
type ActiveModelSelection = typeof ActiveModelSelection.infer

const SelectionBody = ActiveModelSelection
type SelectionBody = typeof SelectionBody.infer

const ProviderAccount = lazy(() =>
  type({
    provider: 'string',
    type: AuthType,
    key: 'string',
    'email?': 'string',
    'orgName?': 'string',
    groundingEligible: 'boolean',
  }),
)
type ProviderAccount = typeof ProviderAccount.infer

const ReLoginAccount = lazy(() =>
  type({
    provider: 'string',
    'email?': 'string',
    'orgName?': 'string',
    cause: 'string',
  }),
)
type ReLoginAccount = typeof ReLoginAccount.infer

const ProviderDescriptor = lazy(() =>
  type({
    id: 'string',
    name: 'string',
    authTypes: AuthType.array(),
  }),
)
type ProviderDescriptor = typeof ProviderDescriptor.infer

const ModelOption = lazy(() =>
  type({
    id: 'string',
    name: 'string',
    'reasoningLevels?': ReasoningLevel.array(),
  }),
)
type ModelOption = typeof ModelOption.infer

const ProviderModels = lazy(() =>
  type({
    provider: 'string',
    'account?': 'string',
    models: ModelOption.array(),
  }),
)
type ProviderModels = typeof ProviderModels.infer

const AuthStatusResponse = lazy(() =>
  type({
    accounts: ProviderAccount.array(),
    reLogin: ReLoginAccount.array(),
    selection: ActiveModelSelection.or('null'),
  }),
)
type AuthStatusResponse = typeof AuthStatusResponse.infer

const AuthProvidersResponse = lazy(() => type({ providers: ProviderDescriptor.array() }))
type AuthProvidersResponse = typeof AuthProvidersResponse.infer

const AuthModelsResponse = lazy(() => type({ providers: ProviderModels.array() }))
type AuthModelsResponse = typeof AuthModelsResponse.infer

const HealthResponse = lazy(() => type({ ok: type.enumerated(true) }))
type HealthResponse = typeof HealthResponse.infer

const ErrorResponse = lazy(() => type({ error: 'string' }))
type ErrorResponse = typeof ErrorResponse.infer

const ChatDeltaPayload = lazy(() => type({ text: 'string' }))
type ChatDeltaPayload = typeof ChatDeltaPayload.infer

const ChatDonePayload = lazy(() =>
  type({
    text: 'string',
    provider: 'string',
    account: 'string',
    model: 'string',
    'grounding?': ChatDoneGrounding,
  }),
)
type ChatDonePayload = typeof ChatDonePayload.infer

const PracticeStatus = lazy(() => type("'active' | 'left' | 'skipped' | 'revealed' | 'submitted'"))
type PracticeStatus = typeof PracticeStatus.infer

const PracticeId = lazy(() => type('string.uuid'))
type PracticeId = typeof PracticeId.infer

const PracticeHelpEvent = lazy(() =>
  type({
    kind: "'hint' | 'clarification'",
    text: 'string',
    createdAt: EpochMs,
  }),
)
type PracticeHelpEvent = typeof PracticeHelpEvent.infer

const PracticeHintOffer = lazy(() =>
  type({
    '+': 'reject',
    id: PracticeId,
  }),
)
type PracticeHintOffer = typeof PracticeHintOffer.infer

const AttemptOutcome = lazy(() => type("'solved' | 'partial' | 'not_yet'"))
type AttemptOutcome = typeof AttemptOutcome.infer

const FeedbackCorrection = lazy(() =>
  type({
    '+': 'reject',
    id: PracticeId,
    text: NonBlankString,
    provider: NonBlankString,
    account: NonBlankString,
    model: NonBlankString,
    createdAt: EpochMs,
    'outcome?': AttemptOutcome,
    'misconception?': NonBlankString,
  }),
)
type FeedbackCorrection = typeof FeedbackCorrection.infer

const PracticeAttempt = lazy(() =>
  type({
    id: PracticeId,
    response: 'string',
    classification: "'independent' | 'assisted'",
    'feedback?': ChatDonePayload,
    'outcome?': AttemptOutcome,
    'misconception?': NonBlankString,
    'corrections?': FeedbackCorrection.array(),
  }),
)
type PracticeAttempt = typeof PracticeAttempt.infer

const PracticeProblemFields = {
  id: PracticeId,
  chatId: ChatId,
  statement: type('string'),
  draft: type('string'),
  'help?': lazy(() => PracticeHelpEvent.array()),
  'hintOffer?': PracticeHintOffer,
  'tags?': 'string[]',
  'tests?': PracticeTests,
  'format?': PracticeFormatSchema,
} as const

const PracticeProblem = lazy(() =>
  type({
    '+': 'reject',
    ...PracticeProblemFields,
    status: "'active' | 'left' | 'skipped'",
    'solution?': 'never',
    'attempt?': 'never',
  }).or({
    '+': 'reject',
    ...PracticeProblemFields,
    status: "'revealed' | 'submitted'",
    'solution?': 'string',
    'attempt?': PracticeAttempt,
  }),
)
type PracticeProblem = typeof PracticeProblem.infer

const PracticeAction = lazy(() =>
  type({
    '+': 'reject',
    action: "'leave'",
    draft: 'string',
  })
    .or({
      '+': 'reject',
      action: "'resume'",
    })
    .or({
      '+': 'reject',
      action: "'reveal'",
    })
    .or({
      '+': 'reject',
      action: "'submit'",
      response: NonBlankString,
    })
    .or({
      '+': 'reject',
      action: "'save-draft'",
      draft: 'string',
    })
    .or({
      '+': 'reject',
      action: "'accept-hint'",
      hintId: PracticeId,
    })
    .or({
      '+': 'reject',
      action: "'decline-hint'",
      hintId: PracticeId,
    })
    .or({
      '+': 'reject',
      action: "'solution-seen'",
    })
    .or({
      '+': 'reject',
      action: "'skip'",
    }),
)
type PracticeAction = typeof PracticeAction.infer

const PracticeResponse = lazy(() => type({ problem: PracticeProblem.or(type.null) }))
type PracticeResponse = typeof PracticeResponse.infer

const PracticeParams = lazy(() => type({ chatId: ChatId, problemId: PracticeId }))
type PracticeParams = typeof PracticeParams.infer

const ChatErrorPayload = lazy(() => type({ message: 'string' }))
type ChatErrorPayload = typeof ChatErrorPayload.infer

const ChatPracticePayload = lazy(() =>
  type({
    '+': 'reject',
    id: PracticeId,
    statement: 'string',
  }),
)
type ChatPracticePayload = typeof ChatPracticePayload.infer

const ChatHintOfferedPayload = lazy(() =>
  type({
    '+': 'reject',
    problemId: PracticeId,
    id: PracticeId,
  }),
)
type ChatHintOfferedPayload = typeof ChatHintOfferedPayload.infer

const ChatSolutionSeenPayload = lazy(() =>
  type({
    '+': 'reject',
    problemId: PracticeId,
  }),
)
type ChatSolutionSeenPayload = typeof ChatSolutionSeenPayload.infer

const ConfirmationRecipient = lazy(() =>
  type({
    projectId: ProjectId,
    provider: 'string',
    account: 'string',
    recipient: 'string',
    trainingNote: 'string',
  }),
)
const ChatConfirmationRequiredPayload = lazy(() =>
  ConfirmationRecipient.merge({
    '+': 'reject',
    dataKind: "'source-excerpts'",
  }).or(
    ConfirmationRecipient.merge({
      '+': 'reject',
      dataKind: "'reused-attempts'",
      originProjects: 'string[]',
    }),
  ),
)
type ChatConfirmationRequiredPayload = typeof ChatConfirmationRequiredPayload.infer

const ChatGroundingUnavailablePayload = lazy(() =>
  type({
    projectId: ProjectId,
    provider: 'string',
    account: 'string',
    eligibleAccounts: ProviderAccount.array(),
  }),
)
type ChatGroundingUnavailablePayload = typeof ChatGroundingUnavailablePayload.infer

const ChatAdaptationPayload = AdaptationNote
type ChatAdaptationPayload = typeof ChatAdaptationPayload.infer
const ChatNotedPayload = TeachingNote
type ChatNotedPayload = typeof ChatNotedPayload.infer

const ProjectPath = lazy(() =>
  NonBlankString.array().narrow(
    (path, ctx) =>
      path.length <= 5 ||
      ctx.reject({ expected: 'at most 5 path steps', actual: `${path.length} steps` }),
  ),
)

const ProposedPath = lazy(() =>
  NonBlankString.array().narrow(
    (path, ctx) =>
      (path.length >= 1 && path.length <= 5) ||
      ctx.reject({ expected: '1 to 5 non-blank path steps', actual: `${path.length} steps` }),
  ),
)

const StepKind = lazy(() => type("'practice' | 'read' | 'build' | 'design'"))
type StepKind = typeof StepKind.infer

const MilestoneSource = lazy(() =>
  type({
    url: 'string.url',
    title: NonBlankString,
    'author?': 'string',
    'date?': 'string',
    'kind?': 'string',
  }),
)
type MilestoneSource = typeof MilestoneSource.infer

const PathStep = lazy(() =>
  type({
    id: NonBlankString,
    kind: StepKind,
    text: NonBlankString,
    conceptTags: NonBlankString.array(),
    'stage?': NonBlankString,
    'repo?': { files: NonBlankString.array() },
  }),
)
type PathStep = typeof PathStep.infer

const Milestone = lazy(() =>
  type({
    id: NonBlankString,
    outcome: NonBlankString,
    conceptTags: NonBlankString.array().atLeastLength(1).atMostLength(3),
    sources: MilestoneSource.array(),
    requires: NonBlankString.array().atMostLength(4),
    'steps?': PathStep.array().atLeastLength(2).atMostLength(6),
    'thread?': NonBlankString,
  }),
)
type Milestone = typeof Milestone.infer

function graphProblem(graph: {
  milestones: readonly { id: string; requires: readonly string[] }[]
  suggestedNext: string
}): string | undefined {
  const ids = new Set<string>()
  for (const milestone of graph.milestones) {
    if (ids.has(milestone.id)) return `duplicate milestone id ${milestone.id}`
    ids.add(milestone.id)
  }
  for (const milestone of graph.milestones) {
    const unknown = milestone.requires.find((id) => !ids.has(id))
    if (unknown !== undefined) return `${milestone.id} requires unknown milestone ${unknown}`
  }
  if (!ids.has(graph.suggestedNext))
    return `suggestedNext ${graph.suggestedNext} is not a milestone`
  const requires = new Map(graph.milestones.map((m) => [m.id, m.requires]))
  const state = new Map<string, 'visiting' | 'done'>()
  const cyclic = (id: string): boolean => {
    if (state.get(id) === 'done') return false
    if (state.get(id) === 'visiting') return true
    state.set(id, 'visiting')
    if ((requires.get(id) ?? []).some(cyclic)) return true
    state.set(id, 'done')
    return false
  }
  const loop = graph.milestones.find((m) => cyclic(m.id))
  return loop === undefined ? undefined : `prerequisites form a cycle through ${loop.id}`
}

const PathGraph = lazy(() =>
  type({
    milestones: Milestone.array().atLeastLength(3).atMostLength(12),
    suggestedNext: NonBlankString,
  }).narrow((graph, ctx) => {
    const problem = graphProblem(graph)
    return (
      problem === undefined || ctx.reject({ expected: 'a valid milestone graph', actual: problem })
    )
  }),
)
type PathGraph = typeof PathGraph.infer

const PathChangeKind = lazy(() =>
  type("'added' | 'dropped' | 'renamed' | 'rewired' | 'detailed' | 'moved'"),
)
type PathChangeKind = typeof PathChangeKind.infer

const PathChange = lazy(() =>
  type({ kind: PathChangeKind, milestoneId: NonBlankString, outcome: NonBlankString }),
)
type PathChange = typeof PathChange.infer

const MilestoneStatus = lazy(() =>
  type("'shown' | 'moved-on-not-shown' | 'suggested-next' | 'available' | 'after'"),
)
type MilestoneStatus = typeof MilestoneStatus.infer

const StepState = lazy(() => type("'not-started' | 'attempted' | 'solved' | 'ticked'"))
type StepState = typeof StepState.infer

const StepProgress = lazy(() => type({ id: NonBlankString, state: StepState }))
type StepProgress = typeof StepProgress.infer

const MilestoneProgress = lazy(() =>
  type({
    id: NonBlankString,
    status: MilestoneStatus,
    shown: 'boolean',
    movedOn: 'boolean',
    available: 'boolean',
    demonstratedTags: 'string[]',
    missingTags: 'string[]',
    'lapse?': NonBlankString,
    after: 'string[]',
    'steps?': StepProgress.array(),
  }),
)
type MilestoneProgress = typeof MilestoneProgress.infer

const PickNext = lazy(() =>
  type({ milestoneIds: 'string[]', preselected: NonBlankString, reason: NonBlankString }),
)
type PickNext = typeof PickNext.infer

const PathProgress = lazy(() =>
  type({
    milestones: MilestoneProgress.array(),
    'nextStepId?': NonBlankString,
    'pickNext?': PickNext,
    'endOfPath?': { notShown: 'string[]' },
  }),
)
type PathProgress = typeof PathProgress.infer

const MarkTargetKind = lazy(() => type("'milestone' | 'step'"))
type MarkTargetKind = typeof MarkTargetKind.infer

const MarkAction = lazy(() => type("'mark' | 'unmark'"))
type MarkAction = typeof MarkAction.infer

const PathMarkRequest = lazy(() => type({ targetKind: MarkTargetKind, targetId: NonBlankString }))
type PathMarkRequest = typeof PathMarkRequest.infer

const StepsPathProposal = lazy(() =>
  type({
    id: 'string',
    path: ProposedPath,
    nextStep: NonBlankString.or(type.null),
    reason: NonBlankString,
    proposedAt: EpochMs,
    'sourceChatId?': NonBlankString,
  }),
)

const PathGrounding = lazy(() => type("'hosted' | 'registry' | 'none'"))
type PathGrounding = typeof PathGrounding.infer

const SearchCost = lazy(() => type({ searches: 'number.integer > 0', usd: 'number >= 0' }))
type SearchCost = typeof SearchCost.infer

const GraphPathProposal = lazy(() =>
  type({
    id: 'string',
    graph: PathGraph,
    changes: PathChange.array(),
    reason: NonBlankString,
    proposedAt: EpochMs,
    'sourceChatId?': NonBlankString,
    'briefId?': 'string',
    'grounding?': PathGrounding,
    'checked?': NonBlankString.array(),
    'searchCost?': SearchCost,
  }),
)
type GraphPathProposal = typeof GraphPathProposal.infer

const PathProposal = lazy(() => StepsPathProposal.or(GraphPathProposal))
type PathProposal = typeof PathProposal.infer

const PathSource = lazy(() => type("'learner' | 'tutor'"))
type PathSource = typeof PathSource.infer

const PathHistoryEntry = lazy(() =>
  type({
    source: PathSource,
    changedAt: EpochMs,
    'briefId?': 'string',
  }).and(
    type({ shape: "'steps'", path: 'string[]', nextStep: 'string | null' }).or({
      shape: "'graph'",
      graph: PathGraph,
    }),
  ),
)
type PathHistoryEntry = typeof PathHistoryEntry.infer

const PathHistoryResponse = lazy(() => type({ history: PathHistoryEntry.array() }))
type PathHistoryResponse = typeof PathHistoryResponse.infer

const SimplePathRequest = lazy(() =>
  type({ 'path?': ProjectPath, 'nextStep?': NonBlankString.or(type.null) }),
)
type SimplePathRequest = typeof SimplePathRequest.infer

const MilestoneWhy = lazy(() =>
  type({
    grounding: PathGrounding,
    concepts: type({ tag: NonBlankString, 'summary?': NonBlankString }).array(),
    prerequisites: type({
      concept: NonBlankString,
      requires: NonBlankString,
      'source?': { title: NonBlankString, 'url?': 'string' },
    }).array(),
  }),
)
type MilestoneWhy = typeof MilestoneWhy.infer

const MilestoneParams = lazy(() => type({ projectId: ProjectId, milestoneId: NonBlankString }))
type MilestoneParams = typeof MilestoneParams.infer

const ChatPathProposedPayload = lazy(() => type({ projectId: ProjectId, proposal: PathProposal }))
type ChatPathProposedPayload = typeof ChatPathProposedPayload.infer

const PathDecision = lazy(() => type("'accept' | 'dismiss'"))
type PathDecision = typeof PathDecision.infer

const PathProposalDecision = lazy(() => type({ proposalId: 'string' }))
type PathProposalDecision = typeof PathProposalDecision.infer

const ChatFiledPayload = lazy(() =>
  type({
    chatId: ChatId,
    projectId: ProjectId,
    projectTitle: 'string',
    previousProjectId: ProjectId.or(type.null),
    createdProject: 'boolean',
  }),
)
type ChatFiledPayload = typeof ChatFiledPayload.infer

const ChatCodeNotesPayload = lazy(() =>
  type({
    codeVersionId: 'string.uuid',
    version: 'number.integer >= 1',
    notes: CodeNote.array(),
  }),
)
type ChatCodeNotesPayload = typeof ChatCodeNotesPayload.infer
const ChatCodeEditorOpenPayload = lazy(() =>
  type({
    '+': 'reject',
    language: CodeLanguage,
    'name?': 'string > 0',
    'starter?': 'string > 0',
  }),
)
type ChatCodeEditorOpenPayload = typeof ChatCodeEditorOpenPayload.infer

const ChatEvent = lazy(() =>
  type({ event: "'delta'", data: ChatDeltaPayload })
    .or({ event: "'done'", data: ChatDonePayload })
    .or({ event: "'error'", data: ChatErrorPayload })
    .or({ event: "'practice'", data: ChatPracticePayload })
    .or({ event: "'hint-offered'", data: ChatHintOfferedPayload })
    .or({ event: "'solution-seen'", data: ChatSolutionSeenPayload })
    .or({ event: "'adaptation'", data: ChatAdaptationPayload })
    .or({ event: "'noted'", data: ChatNotedPayload })
    .or({ event: "'filed'", data: ChatFiledPayload })
    .or({ event: "'path-proposed'", data: ChatPathProposedPayload })
    .or({ event: "'code-notes'", data: ChatCodeNotesPayload })
    .or({ event: "'code-editor-open'", data: ChatCodeEditorOpenPayload })
    .or({ event: "'confirmation-required'", data: ChatConfirmationRequiredPayload })
    .or({ event: "'grounding-unavailable'", data: ChatGroundingUnavailablePayload }),
)
type ChatEvent = typeof ChatEvent.infer

const ProjectPlan = lazy(() =>
  type({
    title: NonBlankString,
    goal: NonBlankString,
    path: ProjectPath,
    nextStep: NonBlankString.or(type.null),
  }),
)
type ProjectPlan = typeof ProjectPlan.infer

const ProjectCreateRequest = lazy(() =>
  ProjectPlan.and({
    'includeChatId?': ChatId,
  }),
)
type ProjectCreateRequest = typeof ProjectCreateRequest.infer

const ProjectDraftResult = lazy(() =>
  type({
    title: NonBlankString,
    goal: NonBlankString,
    path: ProposedPath,
    nextStep: NonBlankString,
  }),
)
type ProjectDraftResult = typeof ProjectDraftResult.infer

const ProjectGoalChange = lazy(() => type({ goal: NonBlankString, changedAt: EpochMs }))
type ProjectGoalChange = typeof ProjectGoalChange.infer

const ContinueTarget = lazy(() =>
  type({
    kind: "'step'",
    milestoneId: NonBlankString,
    stepId: NonBlankString,
    'chatId?': NonBlankString,
  }).or({
    kind: "'chat'",
    milestoneId: NonBlankString,
    'chatId?': NonBlankString,
  }),
)
type ContinueTarget = typeof ContinueTarget.infer

const DirectionPlanStage = lazy(() =>
  type("'questions' | 'answers' | 'diagnostic' | 'draft' | 'proposed' | 'ended'"),
)
type DirectionPlanStage = typeof DirectionPlanStage.infer

const DiagnosticNext = lazy(() => type("'practice' | 'prediction-check' | 'draft'"))
type DiagnosticNext = typeof DiagnosticNext.infer

const DirectionThread = lazy(() =>
  type({ name: NonBlankString, new: 'boolean', chatIds: 'string[]' }),
)
type DirectionThread = typeof DirectionThread.infer

const DirectionPlan = lazy(() =>
  type({
    chatId: NonBlankString,
    stage: DirectionPlanStage,
    lessEvidence: 'boolean',
    remember: 'string[]',
    'refinedGoal?': NonBlankString,
    'goalDecision?': "'use' | 'keep'",
    'proposalId?': 'string',
    'error?': 'string',
    'diagnostic?': { items: 'number.integer >= 0', 'next?': DiagnosticNext },
    'threads?': DirectionThread.array(),
  }),
)
type DirectionPlan = typeof DirectionPlan.infer

const DetailingError = lazy(() => type({ milestoneId: NonBlankString, message: 'string' }))
type DetailingError = typeof DetailingError.infer

const Project = lazy(() =>
  ProjectPlan.and({
    id: ProjectId,
    createdAt: EpochMs,
    'lastActivityAt?': EpochMs,
    goalHistory: ProjectGoalChange.array(),
    'graph?': PathGraph,
    'progress?': PathProgress,
    'pathProposal?': PathProposal,
    'continueTarget?': ContinueTarget,
    'grounding?': PathGrounding,
    'detailing?': NonBlankString,
    'detailingError?': DetailingError,
    'directionBanner?': "'shown' | 'dismissed'",
    'directionPlan?': DirectionPlan,
  }),
)
type Project = typeof Project.infer

const DirectionDraftRequest = lazy(() => type({ 'gist?': 'string', 'chatId?': ChatId }))
type DirectionDraftRequest = typeof DirectionDraftRequest.infer

const DirectionAcceptRequest = lazy(() =>
  type({ '+': 'reject', proposalId: NonBlankString, remember: 'string[]' }),
)
type DirectionAcceptRequest = typeof DirectionAcceptRequest.infer

const DirectionGoalRequest = lazy(() => type({ '+': 'reject', decision: "'use' | 'keep'" }))
type DirectionGoalRequest = typeof DirectionGoalRequest.infer

const ProjectListResponse = lazy(() => type({ projects: Project.array() }))
type ProjectListResponse = typeof ProjectListResponse.infer

const ProjectDraftRequest = lazy(() =>
  type({
    goal: NonBlankString,
    'title?': NonBlankString,
  }),
)
type ProjectDraftRequest = typeof ProjectDraftRequest.infer

const LoginSelectOption = lazy(() =>
  type({ id: 'string', label: 'string', 'description?': 'string' }),
)
type LoginSelectOption = typeof LoginSelectOption.infer

const LoginSelectPayload = lazy(() =>
  type({ message: 'string', options: LoginSelectOption.array() }),
)
type LoginSelectPayload = typeof LoginSelectPayload.infer

const LoginAuthUrlPayload = lazy(() => type({ url: 'string', 'instructions?': 'string' }))
type LoginAuthUrlPayload = typeof LoginAuthUrlPayload.infer

const LoginDeviceCodePayload = lazy(() =>
  type({
    userCode: 'string',
    verificationUri: 'string',
    'intervalSeconds?': 'number',
    'expiresInSeconds?': 'number',
  }),
)
type LoginDeviceCodePayload = typeof LoginDeviceCodePayload.infer

const LoginProgressPayload = lazy(() => type({ message: 'string' }))
type LoginProgressPayload = typeof LoginProgressPayload.infer

const LoginPastePayload = lazy(() => type({ message: 'string', 'placeholder?': 'string' }))
type LoginPastePayload = typeof LoginPastePayload.infer

const LoginDonePayload = lazy(() => type({ account: ProviderAccount }))
type LoginDonePayload = typeof LoginDonePayload.infer

const LoginErrorPayload = lazy(() => type({ message: 'string' }))
type LoginErrorPayload = typeof LoginErrorPayload.infer

const LoginEvent = lazy(() =>
  type({ event: "'select'", data: LoginSelectPayload })
    .or({ event: "'auth_url'", data: LoginAuthUrlPayload })
    .or({ event: "'device_code'", data: LoginDeviceCodePayload })
    .or({ event: "'progress'", data: LoginProgressPayload })
    .or({ event: "'paste'", data: LoginPastePayload })
    .or({ event: "'done'", data: LoginDonePayload })
    .or({ event: "'error'", data: LoginErrorPayload }),
)
type LoginEvent = typeof LoginEvent.infer

export {
  AdaptationNote,
  ChatAdaptationPayload,
  ActiveModelSelection,
  AttemptOutcome,
  AuthModelsResponse,
  AuthProvidersResponse,
  AuthStatusResponse,
  AuthType,
  CancelBody,
  ChatCodeEditorOpenPayload,
  ChatConfirmationRequiredPayload,
  ChatDeltaPayload,
  ChatDetail,
  ChatDiscussionReference,
  ChatDoneGrounding,
  ChatDoneGroundingSource,
  ChatDonePayload,
  ChatErrorPayload,
  ChatEvent,
  ChatGroundingUnavailablePayload,
  ChatHintOfferedPayload,
  ChatId,
  ChatIdParams,
  ChatLearningState,
  ChatListResponse,
  ChatMilestoneRequest,
  ChatThreadRequest,
  ChatMoveRequest,
  ContinueTarget,
  ChatSharingSettings,
  ChatSharingUpdate,
  ChatCodeNotesPayload,
  ChatFiledPayload,
  ChatPathProposedPayload,
  ChatAttachmentUpload,
  ChatMessage,
  CodeLanguage,
  CodeNote,
  CodeNoteKind,
  CodeVersion,
  CodeVersionParams,
  MessageAttachment,
  ChatNotedPayload,
  ChatPracticePayload,
  ChatRequest,
  ChatSolutionSeenPayload,
  ChatSummary,
  DeleteAccountBody,
  EpochMs,
  ErrorResponse,
  GroundingConfirmationBody,
  HealthResponse,
  LoginAuthUrlPayload,
  LoginBody,
  LoginDeviceCodePayload,
  LoginDonePayload,
  LoginErrorPayload,
  LoginEvent,
  LoginPastePayload,
  LoginProgressPayload,
  LoginSelectOption,
  LoginSelectPayload,
  LogoutBody,
  MessageTrace,
  ModelOption,
  NonBlankString,
  PasteBody,
  GraphPathProposal,
  Milestone,
  MilestoneParams,
  MilestoneSource,
  PathChange,
  PathChangeKind,
  PathDecision,
  PathGraph,
  PathHistoryEntry,
  PathMarkRequest,
  PathProgress,
  MarkAction,
  MarkTargetKind,
  MilestoneProgress,
  MilestoneStatus,
  PickNext,
  StepProgress,
  StepState,
  PathHistoryResponse,
  MilestoneWhy,
  PathProposal,
  PathGrounding,
  SearchCost,
  DirectionDraftRequest,
  DirectionAcceptRequest,
  DirectionGoalRequest,
  DirectionPlan,
  DirectionThread,
  DirectionPlanStage,
  DiagnosticNext,
  DetailingError,
  PathProposalDecision,
  PathSource,
  PathStep,
  ProjectChatCreateRequest,
  SimplePathRequest,
  StepKind,
  graphProblem,
  PolicyScopeKind,
  FeedbackCorrection,
  PracticeAction,
  PracticeAttempt,
  PracticeHelpEvent,
  PracticeHintOffer,
  PracticeId,
  PracticeParams,
  PracticeProblem,
  PracticeResponse,
  PracticeStatus,
  Project,
  ProjectDraftRequest,
  ProjectDraftResult,
  ProjectGoalChange,
  ProjectId,
  ProjectIdParams,
  ProjectListResponse,
  ProjectCreateRequest,
  ProjectPlan,
  ProviderAccount,
  ProviderDescriptor,
  ProviderModels,
  ReasoningLevel,
  ReLoginAccount,
  SelectionBody,
  SelectBody,
  TeachingConstitutionSummary,
  TeachingDialId,
  TeachingDialLevel,
  NoteScopeBody,
  NoteScopeChoice,
  OverrideTeachingNote,
  PendingTeachingNote,
  TeachingNote,
  PathPickNote,
  TeachingTurnMode,
}
