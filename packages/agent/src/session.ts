import { createModels, InMemoryCredentialStore } from '@earendil-works/pi-ai'
import type { AuthPrompt, Credential, Models, OAuthCredential } from '@earendil-works/pi-ai'
import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic'
import {
  OAuthRefresher,
  applyAnthropicIdentity,
  createCredentialStore,
  resolveCredentialIdentityKey,
} from '@moko/agent-auth'
import type { AuthCredentialStore, StoredAuthCredential } from '@moko/agent-auth'

/**
 * Provider account session layer for the sidecar (spec #21, tickets #25/#26).
 *
 * Custody contract:
 * - Provider credentials live in the SQLite credential store (the
 *   *credential store*, owned by this sidecar) — one row per provider
 *   account, plaintext at owner-only permissions, path overridable through
 *   `MOKO_CREDENTIAL_STORE_PATH` for tests and local mode. The OS keychain
 *   holds only the moko auth token; the webview is no longer a credential
 *   gateway at all.
 * - pi-ai's `CredentialStore` is one-credential-per-provider by design, so
 *   the selected account's credential is swapped into pi-ai's single slot
 *   at the start of each agent loop turn ({@link AgentSession.prepareTurn}).
 * - The vendored {@link OAuthRefresher} refreshes expired access tokens
 *   transparently before the provider call and persists rotations back into
 *   the credential store; a definitive failure (`invalid_grant`) soft-disables
 *   the row and is surfaced as a re-login state through `/auth/status`.
 * - The *active model selection* — the global (provider, account, model)
 *   triple — is persisted in the store's settings row, resolved here (the
 *   persisted triple, else the single-account default), and applied to the
 *   next turn of any conversation. Accounts are referenced publicly by their
 *   identity key, never by credential-store row id.
 */

const ANTHROPIC = 'anthropic'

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
   * Run pi's stock Anthropic OAuth login. The returned credential is passed
   * through the Anthropic identity-capture hook (bootstrap account/org
   * identity) and upserted into the credential store as a provider account.
   */
  login: (interaction: {
    signal?: AbortSignal
    prompt: (prompt: AuthPrompt) => Promise<string>
    notify: (event: unknown) => void
  }) => Promise<ProviderAccount>
  /** Drop all accounts for the signed-in provider and pi-ai's slot copy. */
  logout: () => Promise<void>
  /** Accounts whose refresh failed definitively since the last login/logout. */
  reLoginAccounts: () => ReLoginAccount[]
}

/**
 * The public account key: the credential's identity key (`email:…|org:…`),
 * or the credential type for identity-less accounts. Stable across restarts
 * and secret-free — safe to expose to the gui.
 *
 * @param {StoredAuthCredential} row - the stored account row.
 * @returns {string} the public account key.
 */
function accountKeyOf(row: StoredAuthCredential): string {
  return resolveCredentialIdentityKey(row.provider, row.credential) ?? row.credential.type
}

function toProviderAccount(row: StoredAuthCredential): ProviderAccount {
  const { credential } = row
  if (credential.type === 'api_key') {
    return { provider: row.provider, type: 'api_key', key: accountKeyOf(row) }
  }
  return {
    provider: row.provider,
    type: 'oauth',
    key: accountKeyOf(row),
    ...(credential.email ? { email: credential.email } : {}),
    ...(credential.orgName ? { orgName: credential.orgName } : {}),
  }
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

/**
 * Create the sidecar session: the SQLite credential store owns every provider
 * credential; pi-ai keeps a single-slot in-memory store that the session
 * swaps the selected account's credential into per turn.
 *
 * @param {object} [options] - optional dependencies.
 * @param {AuthCredentialStore} [options.credentialStore] - store override
 *   (tests); defaults to the env-overridden or platform app-data database.
 * @returns {AgentSession} the session.
 */
function createSession(options?: { credentialStore?: AuthCredentialStore }): AgentSession {
  const credentialStore = options?.credentialStore ?? createCredentialStore()
  const slot = new InMemoryCredentialStore()
  const models = createModels({ credentials: slot })
  models.setProvider(anthropicProvider())
  const reLogin: ReLoginAccount[] = []
  const refresher = buildRefresher({ models, store: credentialStore, reLogin })
  const ctx: SessionContext = { models, credentialStore, slot, refresher, reLogin }

  return {
    models,
    credentialStore,
    listAccounts: () => listAccounts(ctx),
    getActiveSelection: () => getActiveSelection(ctx),
    setActiveSelection: (selection) => setActiveSelection(ctx, selection),
    listAvailableModels: () => listAvailableModels(ctx),
    prepareTurn: () => prepareTurn(ctx),
    forceRefresh: (accountRowId) => forceRefresh(ctx, accountRowId),
    login: (interaction) => login(ctx, interaction),
    logout: () => logout(ctx),
    reLoginAccounts: () => [...ctx.reLogin],
  }
}

// The session's OAuth refresher: refreshes through pi's provider OAuth and
// reports definitive failures (invalid_grant) into the re-login list.
function buildRefresher(deps: {
  models: Models
  store: AuthCredentialStore
  reLogin: ReLoginAccount[]
}): OAuthRefresher {
  return new OAuthRefresher({
    store: deps.store,
    refresh: (credential, signal) => {
      const oauth = deps.models.getProvider(ANTHROPIC)?.auth.oauth
      if (!oauth) {
        return Promise.reject(new Error(`Provider ${ANTHROPIC} has no OAuth refresh`))
      }
      // pi-ai's OAuthCredential is structurally our OAuthCredential (type,
      // refresh, access, expires plus an open index signature).
      return oauth.refresh(credential as OAuthCredential, signal)
    },
    onDefinitiveFailure: (row, cause) => {
      const { credential } = row
      deps.reLogin.push({
        provider: row.provider,
        ...(credential.type === 'oauth' && credential.email ? { email: credential.email } : {}),
        ...(credential.type === 'oauth' && credential.orgName
          ? { orgName: credential.orgName }
          : {}),
        cause,
      })
    },
  })
}

// The active account row for a public account key.
function findAccountRow(
  ctx: SessionContext,
  provider: string,
  account: string,
): StoredAuthCredential | undefined {
  return ctx.credentialStore
    .listAuthCredentials(provider)
    .find((row) => accountKeyOf(row) === account)
}

// Swaps the credential into pi-ai's single slot for the next provider call.
async function swapIntoSlot(
  ctx: SessionContext,
  provider: string,
  credential: Credential,
): Promise<void> {
  // modify is pi's only write path; the slot is rewritten every turn so
  // pi-ai always sees the selected account's current credential.
  await ctx.slot.modify(provider, () => Promise.resolve(credential))
}

// Whether the row is still active after a failed refresh: a definitive
// failure soft-disables it, transient failures leave it active.
function stillActive(ctx: SessionContext, row: StoredAuthCredential): boolean {
  return ctx.credentialStore
    .listAuthCredentials(row.provider)
    .some((candidate) => candidate.id === row.id)
}

// The oauth row from a login upsert; throws when the login stored no account.
function storedOauthRow(rows: StoredAuthCredential[]): StoredAuthCredential {
  const stored = rows.find((row) => row.credential.type === 'oauth')
  if (!stored) {
    throw new Error('Login did not produce a stored provider account')
  }
  return stored
}

// Active (not disabled) provider accounts, secret-free.
function listAccounts(ctx: SessionContext): Promise<ProviderAccount[]> {
  return Promise.resolve(
    ctx.credentialStore.listAuthCredentials().map((row) => toProviderAccount(row)),
  )
}

// The single-account default: that account plus the provider's first catalog
// model. Undefined unless exactly one account is configured.
function defaultSelection(ctx: SessionContext): ResolvedSelection | undefined {
  const rows = ctx.credentialStore.listAuthCredentials()
  const [row] = rows
  if (rows.length !== 1 || row === undefined) {
    return
  }
  const model = ctx.models.getModels(row.provider)[0]
  if (!model) {
    return
  }
  return {
    selection: { provider: row.provider, account: accountKeyOf(row), model: model.id },
    row,
  }
}

// The resolved active selection: the persisted triple while its account row
// and model are still valid, else the single-account default.
function resolveSelection(ctx: SessionContext): ResolvedSelection | undefined {
  const persisted = ctx.credentialStore.getActiveSelection()
  if (persisted) {
    const row = ctx.credentialStore
      .listAuthCredentials(persisted.provider)
      .find((candidate) => candidate.id === persisted.accountId)
    if (row && ctx.models.getModel(persisted.provider, persisted.model)) {
      return {
        selection: {
          provider: persisted.provider,
          account: accountKeyOf(row),
          model: persisted.model,
        },
        row,
      }
    }
  }
  return defaultSelection(ctx)
}

// The resolved active model selection, public triple only.
function getActiveSelection(ctx: SessionContext): Promise<ActiveModelSelection | undefined> {
  return Promise.resolve(resolveSelection(ctx)?.selection)
}

// Validate and persist the active model selection.
async function setActiveSelection(
  ctx: SessionContext,
  selection: ActiveModelSelection,
): Promise<void> {
  const row = findAccountRow(ctx, selection.provider, selection.account)
  if (!row) {
    throw new Error(`Unknown ${selection.provider} account: ${selection.account}`)
  }
  if (!ctx.models.getModel(selection.provider, selection.model)) {
    throw new Error(`Unknown ${selection.provider} model: ${selection.model}`)
  }
  ctx.credentialStore.setActiveSelection({
    provider: selection.provider,
    accountId: row.id,
    model: selection.model,
  })
}

// The picker catalog: per provider with configured auth, the chat models
// pi-ai reports as available. getAvailable runs its auth check against
// pi-ai's single slot, so the provider's first configured account is swapped
// in first (an OAuth slot credential short-circuits the check — no network).
async function listAvailableModels(ctx: SessionContext): Promise<ProviderModels[]> {
  const providers = [
    ...new Set(ctx.credentialStore.listAuthCredentials().map((row) => row.provider)),
  ]
  const entries: ProviderModels[] = []
  for (const provider of providers) {
    const row = ctx.credentialStore.listAuthCredentials(provider)[0]
    if (!row) {
      continue
    }
    await swapIntoSlot(ctx, provider, row.credential as Credential)
    const models = await ctx.models.getAvailable(provider)
    entries.push({ provider, models: models.map((model) => ({ id: model.id, name: model.name })) })
  }
  return entries
}

// Per-turn credential injection: resolves the active model selection,
// refreshes the selected account's OAuth credential when expired and swaps
// it into pi-ai's single slot.
async function prepareTurn(ctx: SessionContext): Promise<TurnPreparation> {
  const resolved = resolveSelection(ctx)
  if (!resolved) {
    return ctx.credentialStore.listAuthCredentials().length === 0
      ? { status: 'no-account' }
      : { status: 'no-selection' }
  }
  try {
    const refreshed = await ctx.refresher.refreshIfNeeded(resolved.row)
    await swapIntoSlot(ctx, resolved.row.provider, refreshed.credential as Credential)
    return {
      status: 'ready',
      credential: refreshed.credential as Credential,
      selection: resolved.selection,
      accountRowId: resolved.row.id,
    }
  } catch (error) {
    // A definitive failure soft-disables the row (reported through
    // reLoginAccounts) and the turn cannot run on a dead credential;
    // transient failures propagate to the caller.
    if (!stillActive(ctx, resolved.row)) {
      return ctx.credentialStore.listAuthCredentials().length === 0
        ? { status: 'no-account' }
        : { status: 'no-selection' }
    }
    throw error
  }
}

// Force a refresh-token rotation now, persist it through the credential
// store, and swap it into pi-ai's slot (the mid-chat 401 recovery primitive).
async function forceRefresh(ctx: SessionContext, accountRowId: number): Promise<Credential> {
  const refreshed = await ctx.refresher.refreshById(accountRowId)
  await swapIntoSlot(ctx, refreshed.provider, refreshed.credential as Credential)
  return refreshed.credential as Credential
}

// Run pi's stock Anthropic OAuth login, capture the account/org identity,
// and upsert the result into the credential store as a provider account.
async function login(
  ctx: SessionContext,
  interaction: {
    signal?: AbortSignal
    prompt: (prompt: AuthPrompt) => Promise<string>
    notify: (event: unknown) => void
  },
): Promise<ProviderAccount> {
  const credential = await ctx.models.login(ANTHROPIC, 'oauth', interaction)
  if (credential.type !== 'oauth') {
    throw new Error('OAuth login did not produce an OAuth credential')
  }
  const withIdentity = await applyAnthropicIdentity(credential, 'login')
  const rows = ctx.credentialStore.upsertAuthCredential(ANTHROPIC, withIdentity)
  const stored = storedOauthRow(rows)
  // pi-ai already persisted the raw login credential into its slot;
  // rewrite it with the identity-enriched copy so both sides agree.
  await swapIntoSlot(ctx, ANTHROPIC, withIdentity as Credential)
  ctx.reLogin.length = 0
  return toProviderAccount(stored)
}

// Drop all accounts for the signed-in provider and pi-ai's slot copy.
async function logout(ctx: SessionContext): Promise<void> {
  ctx.credentialStore.deleteAuthCredentials(ANTHROPIC, 'logout')
  await ctx.models.logout(ANTHROPIC)
  ctx.reLogin.length = 0
}

export {
  createSession,
  type ActiveModelSelection,
  type AgentSession,
  type ProviderAccount,
  type ProviderModels,
  type ReLoginAccount,
  type TurnPreparation,
}
