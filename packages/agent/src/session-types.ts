import type { AuthPrompt, Credential, Models, InMemoryCredentialStore } from '@earendil-works/pi-ai'
import type { AuthCredentialStore, OAuthRefresher, StoredAuthCredential } from '@moko/agent-auth'

/** Secret-free account descriptor for status surfaces and the gui. */
interface ProviderAccount {
  provider: string
  type: 'oauth' | 'api_key'
  /** Stable public account key: the identity key, else the credential type. */
  key: string
  email?: string
  orgName?: string
}

/** An account whose refresh failed definitively: only a re-login recovers it. */
interface ReLoginAccount {
  provider: string
  email?: string
  orgName?: string
  cause: string
}

/**
 * The active model selection as exposed to the gui: the (provider, account,
 * model) triple applied to the next turn of any conversation. `account` is
 * the account's public key — no credential-store row id crosses the seam.
 */
interface ActiveModelSelection {
  provider: string
  account: string
  model: string
}

/** One provider's entry in the picker catalog. */
interface ProviderModels {
  provider: string
  models: { id: string; name: string }[]
}

/** A registered provider the gui can add an account for. */
interface ProviderDescriptor {
  id: string
  name: string
  authTypes: ('oauth' | 'api_key')[]
}

/** The login surface a provider's auth method is driven with. */
interface LoginInteraction {
  signal?: AbortSignal
  prompt: (prompt: AuthPrompt) => Promise<string>
  notify: (event: unknown) => void
}

/** The login request: the provider, the auth kind to run, and pi's login interaction surface. */
interface LoginOptions {
  provider: string
  authType: 'oauth' | 'api_key'
  interaction: LoginInteraction
}

/** How a turn's credential injection resolved. */
type TurnPreparation =
  | {
      status: 'ready'
      credential: Credential
      selection: ActiveModelSelection
      /** The selected account's store row (internal: 401-refresh targeting). */
      accountRowId: number
    }
  /** No provider account is stored (or the only one died): sign in first. */
  | { status: 'no-account' }
  /** Accounts exist but no selection resolves: pick a model first. */
  | { status: 'no-selection' }

interface AgentSession {
  /** pi Models collection backed by the single-slot in-memory store. */
  readonly models: Models
  /** The multi-account credential store backing this session. */
  readonly credentialStore: AuthCredentialStore
  /** Active (not disabled) provider accounts, secret-free. */
  listAccounts: () => Promise<ProviderAccount[]>
  /**
   * The resolved active model selection: the persisted triple while its
   * account and model are still valid, else the single-account default
   * (that account plus the provider's first catalog model). Undefined when
   * neither applies (no accounts, or several with nothing persisted).
   */
  getActiveSelection: () => Promise<ActiveModelSelection | undefined>
  /**
   * Validate (the account is configured, the model is in the provider's
   * catalog) and persist the active model selection. Throws on an unknown
   * account or model.
   */
  setActiveSelection: (selection: ActiveModelSelection) => Promise<void>
  /**
   * The picker catalog: the chat models pi-ai reports as available for each
   * provider with configured auth, from `Models.getAvailable`.
   */
  listAvailableModels: () => Promise<ProviderModels[]>
  /**
   * Per-turn credential injection: resolves the active model selection,
   * refreshes the selected account's OAuth credential when expired
   * (persisting rotations into the credential store) and swaps it into
   * pi-ai's single slot. Resolves `no-account` when no account is stored or
   * the selected account's refresh failed definitively with no other account
   * left (the row is then soft-disabled and reported through
   * {@link AgentSession.reLoginAccounts}); `no-selection` when accounts exist
   * but no selection resolves.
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
  /** Drop all accounts for one provider and pi-ai's slot copy. */
  logout: (provider: string) => Promise<void>
  /**
   * The registered providers the gui can add accounts for: id, display
   * name, and supported auth types (driving the OAuth vs API-key choice).
   */
  listProviders: () => Promise<ProviderDescriptor[]>
  /** Accounts whose refresh failed definitively since the last login/logout. */
  reLoginAccounts: () => ReLoginAccount[]
}

/** Shared state every session operation closes over. */
interface SessionContext {
  readonly models: Models
  readonly credentialStore: AuthCredentialStore
  readonly slot: InMemoryCredentialStore
  readonly refresher: OAuthRefresher
  readonly reLogin: ReLoginAccount[]
}

/** A resolved selection together with the account row backing it. */
interface ResolvedSelection {
  selection: ActiveModelSelection
  row: StoredAuthCredential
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
