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
 * One caller-supplied conversation message. Assistant messages may carry
 * the attribution of the turn that produced them; attribution is
 * all-or-nothing — provider and model ride together.
 */
const ChatMessage = type({
  role: "'user' | 'assistant'",
  content: 'string',
  'provider?': 'string',
  'model?': 'string',
}).narrow(
  (message, ctx) =>
    (message.provider === undefined) === (message.model === undefined) ||
    ctx.reject({
      expected: 'provider and model to be both present or both absent',
      actual: 'only one of provider/model',
      path: ['provider'],
    }),
)
type ChatMessage = typeof ChatMessage.infer

/** The POST /chat request: the caller-owned conversation so far. */
const ChatRequest = type({ messages: ChatMessage.array().atLeastLength(1) })
type ChatRequest = typeof ChatRequest.infer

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

/** One provider's entry in the picker catalog. */
const ProviderModels = type({ provider: 'string', models: ModelOption.array() })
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
})
type ChatDonePayload = typeof ChatDonePayload.infer

/** Chat `error` payload: the turn failed. */
const ChatErrorPayload = type({ message: 'string' })
type ChatErrorPayload = typeof ChatErrorPayload.infer

/** The decoded POST /chat SSE frame: `{event, data}` after parsing `data:`. */
const ChatEvent = type({ event: "'delta'", data: ChatDeltaPayload })
  .or({ event: "'done'", data: ChatDonePayload })
  .or({ event: "'error'", data: ChatErrorPayload })
type ChatEvent = typeof ChatEvent.infer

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
  ChatDeltaPayload,
  ChatDonePayload,
  ChatErrorPayload,
  ChatEvent,
  ChatMessage,
  ChatRequest,
  DeleteAccountBody,
  ErrorResponse,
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
  PasteBody,
  ProviderAccount,
  ProviderDescriptor,
  ProviderModels,
  ReLoginAccount,
  SelectionBody,
  SelectBody,
}
