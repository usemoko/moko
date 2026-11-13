import { createModels, InMemoryCredentialStore } from '@earendil-works/pi-ai'
import type { AuthPrompt, Credential, Models, OAuthCredential } from '@earendil-works/pi-ai'
import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic'
import { OAuthRefresher, applyAnthropicIdentity, createCredentialStore } from '@moko/agent-auth'
import type { AuthCredentialStore, StoredAuthCredential } from '@moko/agent-auth'

/**
 * Provider account session layer for the sidecar (spec #21, ticket #25).
 *
 * Custody contract:
 * - Provider credentials live in the SQLite credential store (the
 *   *credential store*, owned by this sidecar) — one row per provider
 *   account, plaintext at owner-only permissions, path overridable through
 *   `MOKO_CREDENTIAL_STORE_PATH` for tests and local mode. The OS keychain
 *   holds only the moko auth token; the webview is no longer a credential
 *   gateway at all.
 * - pi-ai's `CredentialStore` is one-credential-per-provider by design, so
 *   the active account's credential is swapped into pi-ai's single slot at
 *   the start of each agent loop turn ({@link AgentSession.prepareTurn}).
 * - The vendored {@link OAuthRefresher} refreshes expired access tokens
 *   transparently before the provider call and persists rotations back into
 *   the credential store; a definitive failure (`invalid_grant`) soft-disables
 *   the row and is surfaced as a re-login state through `/auth/status`.
 */

const ANTHROPIC = 'anthropic'

/** Secret-free account descriptor for status surfaces and the gui. */
interface ProviderAccount {
  provider: string
  type: 'oauth' | 'api_key'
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

interface AgentSession {
  /** pi Models collection backed by the single-slot in-memory store. */
  readonly models: Models
  /** The multi-account credential store backing this session. */
  readonly credentialStore: AuthCredentialStore
  /** Active (not disabled) provider accounts, secret-free. */
  listAccounts: () => Promise<ProviderAccount[]>
  /**
   * Per-turn credential injection: refreshes the active account's OAuth
   * credential when expired (persisting rotations into the credential store)
   * and swaps it into pi-ai's single slot. Resolves undefined when no account
   * is stored or the active account's refresh failed definitively (the row is
   * then soft-disabled and reported through {@link AgentSession.reLoginAccounts}).
   */
  prepareTurn: () => Promise<Credential | undefined>
  /**
   * Force a refresh-token rotation now, regardless of expiry, persist the
   * rotated credential through the credential store, and swap it into pi-ai's
   * slot. This is the mid-chat 401 recovery primitive: pi never retries 401s,
   * so the caller catches the 401, calls this, and retries once.
   */
  forceRefresh: () => Promise<Credential>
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

function toProviderAccount(row: StoredAuthCredential): ProviderAccount {
  const { credential } = row
  if (credential.type === 'api_key') {
    return { provider: row.provider, type: 'api_key' }
  }
  return {
    provider: row.provider,
    type: 'oauth',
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

/**
 * Create the sidecar session: the SQLite credential store owns every provider
 * credential; pi-ai keeps a single-slot in-memory store that the session
 * swaps the active account's credential into per turn.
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
    prepareTurn: () => prepareTurn(ctx),
    forceRefresh: () => forceRefresh(ctx),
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

// Active account row for the provider (multi-account selection lands in #26).
function activeRow(ctx: SessionContext, provider: string): StoredAuthCredential | undefined {
  return ctx.credentialStore.listAuthCredentials(provider)[0]
}

// Swaps the credential into pi-ai's single slot for the next provider call.
async function swapIntoSlot(ctx: SessionContext, credential: Credential): Promise<void> {
  // modify is pi's only write path; the slot is rewritten every turn so
  // pi-ai always sees the active account's current credential.
  await ctx.slot.modify(ANTHROPIC, () => Promise.resolve(credential))
}

// Whether the row is still active after a failed refresh: a definitive
// failure soft-disables it, transient failures leave it active.
function stillActive(ctx: SessionContext, row: StoredAuthCredential): boolean {
  return ctx.credentialStore
    .listAuthCredentials(ANTHROPIC)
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

// Per-turn credential injection: refreshes the active account's OAuth
// credential when expired and swaps it into pi-ai's single slot. Resolves
// undefined when no account is stored or the active account's refresh failed
// definitively.
async function prepareTurn(ctx: SessionContext): Promise<Credential | undefined> {
  const row = activeRow(ctx, ANTHROPIC)
  if (!row) {
    return
  }
  try {
    const refreshed = await ctx.refresher.refreshIfNeeded(row)
    await swapIntoSlot(ctx, refreshed.credential as Credential)
    return refreshed.credential as Credential
  } catch (error) {
    // A definitive failure soft-disables the row (reported through
    // reLoginAccounts) and the turn cannot run on a dead credential;
    // transient failures propagate to the caller.
    if (!stillActive(ctx, row)) {
      return
    }
    throw error
  }
}

// Force a refresh-token rotation now, persist it through the credential
// store, and swap it into pi-ai's slot (the mid-chat 401 recovery primitive).
async function forceRefresh(ctx: SessionContext): Promise<Credential> {
  const row = activeRow(ctx, ANTHROPIC)
  if (!row) {
    throw new Error('No provider account to refresh')
  }
  const refreshed = await ctx.refresher.refreshById(row.id)
  await swapIntoSlot(ctx, refreshed.credential as Credential)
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
  await swapIntoSlot(ctx, withIdentity as Credential)
  ctx.reLogin.length = 0
  return toProviderAccount(stored)
}

// Drop all accounts for the signed-in provider and pi-ai's slot copy.
async function logout(ctx: SessionContext): Promise<void> {
  ctx.credentialStore.deleteAuthCredentials(ANTHROPIC, 'logout')
  await ctx.models.logout(ANTHROPIC)
  ctx.reLogin.length = 0
}

export { createSession, type AgentSession, type ProviderAccount, type ReLoginAccount }
