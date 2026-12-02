import type {
  Api,
  AuthPrompt,
  Credential,
  Model,
  Models,
  InMemoryCredentialStore,
} from '@earendil-works/pi-ai'
import type { AuthCredentialStore, OAuthRefresher, StoredAuthCredential } from '@moko/agent-auth'
import type {
  ActiveModelSelection,
  ProviderAccount,
  ProviderDescriptor,
  ProviderModels,
  ReLoginAccount,
} from '@moko/agent-contract'

/**
 * The wire-facing shapes (provider accounts, re-login state, the active
 * model selection, provider/catalog descriptors) are the shared contract's
 * inferred types — defined once in `@moko/agent-contract`, never maintained
 * again here (spec #22, ticket #31). This module owns only the session
 * machinery built on top of them.
 */

interface LoginInteraction {
  signal?: AbortSignal
  prompt: (prompt: AuthPrompt) => Promise<string>
  notify: (event: unknown) => void
}

interface LoginOptions {
  provider: string
  authType: 'oauth' | 'api_key'
  interaction: LoginInteraction
}

type TurnPreparation =
  | {
      status: 'ready'
      credential: Credential
      selection: ActiveModelSelection
      /** The selected account's store row (internal: 401-refresh targeting). */
      accountRowId: number
      model: Model<Api>
    }
  | { status: 'no-account' }
  | { status: 'no-selection' }
  | { status: 'catalog-unavailable' }

interface AgentSession {
  /** pi Models collection backed by the single-slot in-memory store. */
  readonly models: Models
  readonly credentialStore: AuthCredentialStore
  /** Active (not disabled) provider accounts, secret-free. */
  listAccounts: () => Promise<ProviderAccount[]>
  /**
   * The resolved active model selection: the persisted triple while its
   * account row is present (SIWC membership confirmed, or kept across a
   * transient catalog failure), else the single-account default (that
   * account plus its catalog default — SIWC skips chat-latest). Undefined
   * when neither applies (no accounts, or several with nothing persisted).
   */
  getActiveSelection: () => Promise<ActiveModelSelection | undefined>
  /**
   * Validate (the account is configured, the model is in that account's
   * catalog — SIWC official list or the provider static catalog) and
   * persist the active model selection. Throws on an unknown account or model.
   */
  setActiveSelection: (selection: ActiveModelSelection) => Promise<void>
  listAvailableModels: () => Promise<ProviderModels[]>
  /**
   * Per-turn credential injection: resolves the active model selection,
   * refreshes the selected account's OAuth credential when expired
   * (persisting rotations into the credential store) and swaps it into
   * pi-ai's single slot. On `ready`, includes the resolved chat
   * {@link Model} for streaming (static catalog or SIWC-synthesized
   * Responses descriptor) only after positive catalog membership.
   * Resolves `no-account` when no account is stored or the selected
   * account's refresh failed definitively with no other account left (the
   * row is then soft-disabled and reported through
   * {@link AgentSession.reLoginAccounts}); `no-selection` when accounts
   * exist but no selection resolves; `catalog-unavailable` when a
   * persisted SIWC selection cannot be verified against a temporary
   * upstream catalog failure.
   */
  prepareTurn: () => Promise<TurnPreparation>
  /**
   * Force a refresh-token rotation now, regardless of expiry, persist the
   * rotated credential through the credential store, and swap it into pi-ai's
   * slot. This is the mid-chat 401 recovery primitive: pi never retries 401s,
   * so the caller catches the 401, calls this for the turn's account, and
   * retries once.
   */
  forceRefresh: (accountRowId: number) => Promise<Credential>
  /**
   * Run pi's login for a registered provider and auth type ('oauth' or
   * 'api_key') and store the result as a provider account. OAuth results
   * pass through the provider's identity-capture hook (Anthropic's
   * bootstrap account/org identity); repeating the flow adds a distinct
   * identity-keyed account while the same identity replaces its row in
   * place.
   */
  login: (options: LoginOptions) => Promise<ProviderAccount>
  /**
   * Remove one provider account by its public key, re-homing the active
   * model selection when it pointed at the removed row. Resolves false when
   * no such active account exists.
   */
  deleteAccount: (provider: string, account: string) => Promise<boolean>
  logout: (provider: string) => Promise<void>
  listProviders: () => Promise<ProviderDescriptor[]>
  reLoginAccounts: () => ReLoginAccount[]
}

interface SessionContext {
  readonly models: Models
  readonly credentialStore: AuthCredentialStore
  readonly slot: InMemoryCredentialStore
  readonly refresher: OAuthRefresher
}

interface ResolvedSelection {
  selection: ActiveModelSelection
  row: StoredAuthCredential
  /**
   * False only when a persisted SIWC selection is kept across a transient
   * catalog failure (status may show it; chat must not send).
   */
  membershipConfirmed: boolean
}

export type {
  ActiveModelSelection,
  AgentSession,
  LoginInteraction,
  LoginOptions,
  ProviderAccount,
  ProviderDescriptor,
  ProviderModels,
  ReLoginAccount,
  ResolvedSelection,
  SessionContext,
  TurnPreparation,
}
