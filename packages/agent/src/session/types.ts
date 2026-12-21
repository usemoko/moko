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
      accountRowId: number
      model: Model<Api>
    }
  | { status: 'no-account' }
  | { status: 'no-selection' }
  | { status: 'catalog-unavailable' }

type AccountTurnPreparation =
  | { status: 'ready'; credential: Credential; model: Model<Api> }
  | { status: 'unavailable' }

interface AgentSession {
  readonly models: Models
  readonly credentialStore: AuthCredentialStore
  listAccounts: () => Promise<ProviderAccount[]>
  getActiveSelection: () => Promise<ActiveModelSelection | undefined>
  setActiveSelection: (selection: ActiveModelSelection) => Promise<void>
  listAvailableModels: () => Promise<ProviderModels[]>
  prepareTurn: () => Promise<TurnPreparation>
  prepareAccountTurn: (
    provider: string,
    account: string,
    modelId: string,
  ) => Promise<AccountTurnPreparation>
  forceRefresh: (accountRowId: number) => Promise<Credential>
  login: (options: LoginOptions) => Promise<ProviderAccount>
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
  membershipConfirmed: boolean
}

export type {
  AccountTurnPreparation,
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
