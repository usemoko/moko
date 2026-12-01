/**
 * Shared arktype contract for the @moko/agent sidecar HTTP API
 * (spec #22, ticket #31).
 *
 * Every sidecar request/response schema and both SSE event families live
 * here, defined once as runtime schemas whose inferred types the sidecar
 * and the gui share — no hand-maintained wire interfaces on either side.
 *
 * The SSE event schemas ({@link ChatEvent}, {@link LoginEvent}) describe the
 * DECODED frame — `{event: <name>, data: <payload>}` — not the on-wire SSE
 * framing (`event:` / `data:` lines), which stays hono's streamSSE format.
 * The sidecar validates every payload it writes; the gui validates every
 * frame it parses, so neither side can emit or accept a drifted shape.
 *
 * Browser-safe by construction: this package depends only on arktype, so
 * the gui can import the runtime schemas (not just types) without pulling
 * Node APIs into the webview bundle.
 */
import { type } from 'arktype'

/** The auth kinds a provider account can be created with. */
const AuthType = type("'oauth' | 'api_key'")
type AuthType = typeof AuthType.infer

// A present answer string must carry at least one non-whitespace character
// (the paste/select endpoints historically reject blank input with 400).
const NonBlankString = type('string').narrow(
  (value, ctx) =>
    value.trim().length > 0 || ctx.reject({ expected: 'a non-blank string', actual: value }),
)

/**
 * Epoch milliseconds on the wire (JSON number). Chat summaries and messages
 * stamp createdAt this way so both sides share one clock unit.
 */
const EpochMs = type('number.integer >= 0')
type EpochMs = typeof EpochMs.infer

/** A chat's public id: UUID string on path params and request bodies. */
const ChatId = type('string.uuid')
type ChatId = typeof ChatId.infer

/** One Project-source citation on a grounded chat `done` payload. */
const ChatDoneGroundingSource = type({
  sourceId: 'string',
  name: 'string',
  'page?': 'number.integer >= 1',
})
type ChatDoneGroundingSource = typeof ChatDoneGroundingSource.infer

/**
 * Optional grounding label on chat `done`: citations for a grounded turn,
 * or an empty sources list when the learner chose labelled general help.
 * Absent on turns that never considered Project sources.
 */
const ChatDoneGrounding = type({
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
})
type ChatDoneGrounding = typeof ChatDoneGrounding.infer

/**
 * One stored conversation message. Discriminated on role: user turns carry
 * text + createdAt; assistant turns add the selection attribution that
 * produced them (provider, account, model — all required together).
 */
const ChatMessage = type({
  role: "'user'",
  text: 'string',
  createdAt: EpochMs,
}).or({
  role: "'assistant'",
  text: 'string',
  createdAt: EpochMs,
  provider: 'string > 0',
  account: 'string > 0',
  model: 'string > 0',
  /** Persisted done-frame grounding when this turn considered Project sources. */
  'grounding?': ChatDoneGrounding,
})
type ChatMessage = typeof ChatMessage.infer

/**
 * Optional Focus claim attached to a learner text turn.
 * Clients send a reference only; the sidecar resolves the evidence.
 */
const ChatDiscussionReference = type({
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
)
type ChatDiscussionReference = typeof ChatDiscussionReference.infer

/**
 * The POST /chat request: sidecar-owned history. Strict union:
 * learner text, explicit practice gate, or feedback on a submitted problem.
 * Legacy caller-owned `messages` arrays are not accepted.
 */
const ChatRequest = type({
  '+': 'reject',
  chatId: ChatId,
  text: NonBlankString,
  /** Opt into labelled general help without sending sources or reused attempts. */
  'grounding?': "'general-help'",
  /**
   * Focus (or later Project) claim under discussion. Evidence is resolved
   * server-side; clients must not supply attempt bodies.
   */
  'discussion?': ChatDiscussionReference,
})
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
type ChatRequest = typeof ChatRequest.infer

/** Path/query params that name one chat by UUID. */
const ChatIdParams = type({ chatId: ChatId })
type ChatIdParams = typeof ChatIdParams.infer

/** A Project's public id: UUID string on path params and nested chat summaries. */
const ProjectId = type('string.uuid')
type ProjectId = typeof ProjectId.infer

/** Path params that name one Project by UUID. */
const ProjectIdParams = type({ projectId: ProjectId })
type ProjectIdParams = typeof ProjectIdParams.infer

/**
 * One row of the chat list: id, display title, creation time, and optional
 * owning Project (absent for Standalone chats).
 */
const ChatSummary = type({
  id: ChatId,
  title: 'string',
  createdAt: EpochMs,
  'projectId?': ProjectId,
})
type ChatSummary = typeof ChatSummary.infer

/** GET /chats response. */
const ChatListResponse = type({ chats: ChatSummary.array() })
type ChatListResponse = typeof ChatListResponse.infer

/** Teaching counters on a chat detail when a check is pending or was skipped. */
const ChatLearningState = type({
  pendingCheck: 'boolean',
  skippedChecks: 'number.integer >= 0',
})
type ChatLearningState = typeof ChatLearningState.infer

/** GET /chats/:chatId response: summary plus ordered messages. */
const ChatDetail = type({
  chat: ChatSummary,
  messages: ChatMessage.array(),
  'learning?': ChatLearningState,
})
type ChatDetail = typeof ChatDetail.infer

/**
 * The POST /auth/login body. The body itself is optional — an absent (or
 * explicit `null`) body keeps the day-one anthropic/OAuth default — but a
 * body that IS present must name its provider explicitly; `{}` is invalid.
 */
const LoginBody = type({
  provider: 'string > 0',
  'type?': AuthType,
})
type LoginBody = typeof LoginBody.infer

/**
 * The POST /auth/logout body: drop one provider's accounts. An absent (or
 * explicit `null`) body signs out of every provider; that default is why
 * this schema validates `LogoutBody | null` at the route.
 */
const LogoutBody = type({ provider: 'string > 0' })
type LogoutBody = typeof LogoutBody.infer

/** The POST /auth/login/paste body: the pasted OAuth code, URL, or API key. */
const PasteBody = type({ input: NonBlankString })
type PasteBody = typeof PasteBody.infer

/** The POST /auth/login/select body: the picked option id of a `select` event. */
const SelectBody = type({ option: NonBlankString })
type SelectBody = typeof SelectBody.infer

/** Cancellation ignores any well-formed JSON payload; absence is normalized to null. */
const CancelBody = type('unknown')
type CancelBody = typeof CancelBody.infer

/** The POST /auth/accounts/delete body: the account's public {provider, key} pair. */
const DeleteAccountBody = type({ provider: 'string > 0', account: 'string > 0' })
type DeleteAccountBody = typeof DeleteAccountBody.infer

/**
 * POST /projects/:projectId/grounding-confirmations records consent for one
 * account and data kind. The default is source excerpts.
 */
const GroundingConfirmationBody = type({
  provider: 'string > 0',
  account: 'string > 0',
  'dataKind?': "'source-excerpts' | 'reused-attempts'",
})
type GroundingConfirmationBody = typeof GroundingConfirmationBody.infer

/**
 * The active model selection: the (provider, account, model) triple applied
 * to the next turn of any conversation. `account` is the account's public
 * key — no credential-store row id crosses the seam. Also the POST
 * /auth/selection body.
 */
const ActiveModelSelection = type({
  provider: 'string > 0',
  account: 'string > 0',
  model: 'string > 0',
})
type ActiveModelSelection = typeof ActiveModelSelection.infer

/** The POST /auth/selection body — the same shape as the active selection. */
const SelectionBody = ActiveModelSelection
type SelectionBody = typeof SelectionBody.infer

/** Secret-free account descriptor for status surfaces and the gui. */
const ProviderAccount = type({
  provider: 'string',
  type: AuthType,
  /** Stable public account key: the identity key, else the credential type. */
  key: 'string',
  'email?': 'string',
  'orgName?': 'string',
  /**
   * Whether this account may receive Project-source excerpts on grounded
   * turns (Sign in with ChatGPT or a Kimi For Coding key, and not blocked
   * after terminal SIWC `subscription_sharing_user_not_eligible`).
   */
  groundingEligible: 'boolean',
})
type ProviderAccount = typeof ProviderAccount.infer

/** An account whose refresh failed definitively: only a re-login recovers it. */
const ReLoginAccount = type({
  provider: 'string',
  'email?': 'string',
  'orgName?': 'string',
  cause: 'string',
})
type ReLoginAccount = typeof ReLoginAccount.infer

/** A registered provider the gui can add an account for. */
const ProviderDescriptor = type({
  id: 'string',
  name: 'string',
  authTypes: AuthType.array(),
})
type ProviderDescriptor = typeof ProviderDescriptor.infer

/** One entry of the picker catalog. */
const ModelOption = type({ id: 'string', name: 'string' })
type ModelOption = typeof ModelOption.infer

/** One provider's entry in the picker catalog; optional account scopes OAuth catalogs. */
const ProviderModels = type({
  provider: 'string',
  'account?': 'string',
  models: ModelOption.array(),
})
type ProviderModels = typeof ProviderModels.infer

/** The GET /auth/status response: the gui's bootstrap. */
const AuthStatusResponse = type({
  accounts: ProviderAccount.array(),
  reLogin: ReLoginAccount.array(),
  selection: ActiveModelSelection.or('null'),
})
type AuthStatusResponse = typeof AuthStatusResponse.infer

/** The GET /auth/providers response: the addable providers. */
const AuthProvidersResponse = type({ providers: ProviderDescriptor.array() })
type AuthProvidersResponse = typeof AuthProvidersResponse.infer

/** The GET /auth/models response: chat models per provider with configured auth. */
const AuthModelsResponse = type({ providers: ProviderModels.array() })
type AuthModelsResponse = typeof AuthModelsResponse.infer

/** The GET /health response. */
const HealthResponse = type({ ok: type.enumerated(true) })
type HealthResponse = typeof HealthResponse.infer

/** Every non-SSE error response: the sidecar's uniform error envelope. */
const ErrorResponse = type({ error: 'string' })
type ErrorResponse = typeof ErrorResponse.infer

// --- SSE payloads (the JSON `data:` half of one frame) ---------------------

/** Chat `delta` payload: one assistant text delta. */
const ChatDeltaPayload = type({ text: 'string' })
type ChatDeltaPayload = typeof ChatDeltaPayload.infer

/** Chat `done` payload: the full reply plus its selection attribution. */
const ChatDonePayload = type({
  text: 'string',
  provider: 'string',
  account: 'string',
  model: 'string',
  'grounding?': ChatDoneGrounding,
})
type ChatDonePayload = typeof ChatDonePayload.infer

/** Lifecycle of one Standalone practice problem. */
const PracticeStatus = type("'active' | 'left' | 'skipped' | 'revealed' | 'submitted'")
type PracticeStatus = typeof PracticeStatus.infer

/** Practice problem / attempt / hint-offer public id (UUID). */
const PracticeId = type('string.uuid')
type PracticeId = typeof PracticeId.infer

/**
 * Accepted help on a problem. Hints gate attempt classification; clarifications
 * do not. Unaccepted offer text never appears here.
 */
const PracticeHelpEvent = type({
  kind: "'hint' | 'clarification'",
  text: 'string',
  createdAt: EpochMs,
})
type PracticeHelpEvent = typeof PracticeHelpEvent.infer

/** Pending hint offer on the wire: id only — never the unaccepted text. */
const PracticeHintOffer = type({
  '+': 'reject',
  id: PracticeId,
})
type PracticeHintOffer = typeof PracticeHintOffer.infer

/**
 * Independent attempt after submit-before-reveal. Optional feedback is the
 * bound model reply (`ChatDonePayload`). Classification is fixed at submit
 * from accepted hint events (`assisted` if any, else `independent`).
 * Corrections (#91) are append-only and never rewrite original feedback.
 */
const FeedbackCorrection = type({
  '+': 'reject',
  id: PracticeId,
  text: NonBlankString,
  provider: NonBlankString,
  account: NonBlankString,
  model: NonBlankString,
  createdAt: EpochMs,
})
type FeedbackCorrection = typeof FeedbackCorrection.infer

const PracticeAttempt = type({
  id: PracticeId,
  response: 'string',
  classification: "'independent' | 'assisted'",
  'feedback?': ChatDonePayload,
  'corrections?': FeedbackCorrection.array(),
})
type PracticeAttempt = typeof PracticeAttempt.infer

const PracticeProblemFields = {
  id: PracticeId,
  chatId: ChatId,
  statement: type('string'),
  draft: type('string'),
  'help?': PracticeHelpEvent.array(),
  'hintOffer?': PracticeHintOffer,
} as const

/**
 * Practice problem wire shape. Active/left/skipped reject `solution` and
 * `attempt` so Focus and SSE cannot leak the prepared solution; revealed/
 * submitted may carry them. Discriminated on `status` for clean narrowing.
 * Pending `hintOffer` is id-only; accepted help lives in `help`.
 */
const PracticeProblem = type({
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
})
type PracticeProblem = typeof PracticeProblem.infer

/** Focus action body for POST …/practice/:problemId. */
const PracticeAction = type({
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
  })
type PracticeAction = typeof PracticeAction.infer

/** GET /chats/:chatId/practice response. */
const PracticeResponse = type({ problem: PracticeProblem.or(type.null) })
type PracticeResponse = typeof PracticeResponse.infer

/** Path params for a practice action on one problem. */
const PracticeParams = type({ chatId: ChatId, problemId: PracticeId })
type PracticeParams = typeof PracticeParams.infer

/** Chat `error` payload: the turn failed. */
const ChatErrorPayload = type({ message: 'string' })
type ChatErrorPayload = typeof ChatErrorPayload.infer

/**
 * Chat `practice` payload: a newly opened problem. Solution and other keys
 * are rejected so SSE cannot leak the prepared solution.
 */
const ChatPracticePayload = type({
  '+': 'reject',
  id: PracticeId,
  statement: 'string',
})
type ChatPracticePayload = typeof ChatPracticePayload.infer

/**
 * Chat `hint-offered` payload: pending offer id only. Unaccepted hint text
 * must never ride the SSE frame.
 */
const ChatHintOfferedPayload = type({
  '+': 'reject',
  problemId: PracticeId,
  id: PracticeId,
})
type ChatHintOfferedPayload = typeof ChatHintOfferedPayload.infer

/** Chat `solution-seen` payload: problem moved to revealed. */
const ChatSolutionSeenPayload = type({
  '+': 'reject',
  problemId: PracticeId,
})
type ChatSolutionSeenPayload = typeof ChatSolutionSeenPayload.infer

/**
 * `confirmation-required` ends a turn before the first send of either kind of
 * Project evidence to the selected account.
 */
const ConfirmationRecipient = type({
  projectId: ProjectId,
  provider: 'string',
  account: 'string',
  recipient: 'string',
  trainingNote: 'string',
})
const ChatConfirmationRequiredPayload = ConfirmationRecipient.merge({
  '+': 'reject',
  dataKind: "'source-excerpts'",
}).or(
  ConfirmationRecipient.merge({
    '+': 'reject',
    dataKind: "'reused-attempts'",
    originProjects: 'string[]',
  }),
)
type ChatConfirmationRequiredPayload = typeof ChatConfirmationRequiredPayload.infer

/**
 * Chat `grounding-unavailable` payload: the selected account cannot receive
 * excerpts; names every currently eligible connected account.
 */
const ChatGroundingUnavailablePayload = type({
  projectId: ProjectId,
  provider: 'string',
  account: 'string',
  eligibleAccounts: ProviderAccount.array(),
})
type ChatGroundingUnavailablePayload = typeof ChatGroundingUnavailablePayload.infer

/** The decoded POST /chat SSE frame: `{event, data}` after parsing `data:`. */
const ChatEvent = type({ event: "'delta'", data: ChatDeltaPayload })
  .or({ event: "'done'", data: ChatDonePayload })
  .or({ event: "'error'", data: ChatErrorPayload })
  .or({ event: "'practice'", data: ChatPracticePayload })
  .or({ event: "'hint-offered'", data: ChatHintOfferedPayload })
  .or({ event: "'solution-seen'", data: ChatSolutionSeenPayload })
  .or({ event: "'confirmation-required'", data: ChatConfirmationRequiredPayload })
  .or({ event: "'grounding-unavailable'", data: ChatGroundingUnavailablePayload })
type ChatEvent = typeof ChatEvent.infer

// --- Projects (spec #92) ----------------------------------------------------

/** Ordered suggested path: non-blank steps, at most five (empty allowed on save). */
const ProjectPath = NonBlankString.array().narrow(
  (path, ctx) =>
    path.length <= 5 ||
    ctx.reject({ expected: 'at most 5 path steps', actual: `${path.length} steps` }),
)

/**
 * Editable plan a learner reviews before create/update. Path may be empty and
 * nextStep null when the learner skips suggestions.
 */
const ProjectPlan = type({
  title: NonBlankString,
  goal: NonBlankString,
  path: ProjectPath,
  nextStep: NonBlankString.or(type.null),
})
type ProjectPlan = typeof ProjectPlan.infer

/**
 * POST /projects body (#93): reviewed plan plus optional Standalone chat to
 * move into the Project. Omitted includeChatId leaves the chat Standalone.
 * Chat-shared material never becomes a Project source on include.
 */
const ProjectCreateRequest = ProjectPlan.and({
  'includeChatId?': ChatId,
})
type ProjectCreateRequest = typeof ProjectCreateRequest.infer

/**
 * Provider draft result: same fields as {@link ProjectPlan}, but must include
 * at least one path step and a non-blank nextStep. Incomplete drafts are a
 * recoverable provider error, not a learner-facing empty plan.
 */
const ProjectDraftResult = type({
  title: NonBlankString,
  goal: NonBlankString,
  path: NonBlankString.array().narrow(
    (path, ctx) =>
      (path.length >= 1 && path.length <= 5) ||
      ctx.reject({
        expected: '1 to 5 non-blank path steps',
        actual: `${path.length} steps`,
      }),
  ),
  nextStep: NonBlankString,
})
type ProjectDraftResult = typeof ProjectDraftResult.infer

/** One entry in a Project's versioned goal history. */
const ProjectGoalChange = type({ goal: NonBlankString, changedAt: EpochMs })
type ProjectGoalChange = typeof ProjectGoalChange.infer

/** Durable Project: plan plus id, creation time, and goal history. */
const Project = ProjectPlan.and({
  id: ProjectId,
  createdAt: EpochMs,
  goalHistory: ProjectGoalChange.array(),
})
type Project = typeof Project.infer

/** GET /projects response. */
const ProjectListResponse = type({ projects: Project.array() })
type ProjectListResponse = typeof ProjectListResponse.infer

/** POST /projects/draft body: goal required; optional title hint. */
const ProjectDraftRequest = type({
  goal: NonBlankString,
  'title?': NonBlankString,
})
type ProjectDraftRequest = typeof ProjectDraftRequest.infer

/** One option of a login `select` payload. */
const LoginSelectOption = type({ id: 'string', label: 'string', 'description?': 'string' })
type LoginSelectOption = typeof LoginSelectOption.infer

/** Login `select` payload: the flow asks the user to pick a login method. */
const LoginSelectPayload = type({ message: 'string', options: LoginSelectOption.array() })
type LoginSelectPayload = typeof LoginSelectPayload.infer

/** Login `auth_url` payload: open `url` in the system browser. */
const LoginAuthUrlPayload = type({ url: 'string', 'instructions?': 'string' })
type LoginAuthUrlPayload = typeof LoginAuthUrlPayload.infer

/** Login `device_code` payload: show the user code and where to enter it. */
const LoginDeviceCodePayload = type({
  userCode: 'string',
  verificationUri: 'string',
  'intervalSeconds?': 'number',
  'expiresInSeconds?': 'number',
})
type LoginDeviceCodePayload = typeof LoginDeviceCodePayload.infer

/** Login `progress` payload: a status line from the flow. */
const LoginProgressPayload = type({ message: 'string' })
type LoginProgressPayload = typeof LoginProgressPayload.infer

/** Login `paste` payload: pasted input (OAuth code/URL or API key) is pending. */
const LoginPastePayload = type({ message: 'string', 'placeholder?': 'string' })
type LoginPastePayload = typeof LoginPastePayload.infer

/** Login `done` payload (terminal): the account the flow created. */
const LoginDonePayload = type({ account: ProviderAccount })
type LoginDonePayload = typeof LoginDonePayload.infer

/** Login `error` payload (terminal): the flow failed or was cancelled. */
const LoginErrorPayload = type({ message: 'string' })
type LoginErrorPayload = typeof LoginErrorPayload.infer

/** The decoded POST /auth/login SSE frame: `{event, data}` after parsing `data:`. */
const LoginEvent = type({ event: "'select'", data: LoginSelectPayload })
  .or({ event: "'auth_url'", data: LoginAuthUrlPayload })
  .or({ event: "'device_code'", data: LoginDeviceCodePayload })
  .or({ event: "'progress'", data: LoginProgressPayload })
  .or({ event: "'paste'", data: LoginPastePayload })
  .or({ event: "'done'", data: LoginDonePayload })
  .or({ event: "'error'", data: LoginErrorPayload })
type LoginEvent = typeof LoginEvent.infer

export {
  ActiveModelSelection,
  AuthModelsResponse,
  AuthProvidersResponse,
  AuthStatusResponse,
  AuthType,
  CancelBody,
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
  ChatMessage,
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
  ModelOption,
  NonBlankString,
  PasteBody,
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
  ReLoginAccount,
  SelectionBody,
  SelectBody,
}
