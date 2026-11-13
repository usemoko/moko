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
  id: number
  provider: string
  type: 'oauth' | 'api_key'
  email?: string
  orgName?: string
  /** Epoch milliseconds; present on OAuth credentials. */
  expires?: number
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
    return { id: row.id, provider: row.provider, type: 'api_key' }
  }
  return {
    id: row.id,
    provider: row.provider,
    type: 'oauth',
    ...(credential.email ? { email: credential.email } : {}),
    ...(credential.orgName ? { orgName: credential.orgName } : {}),
    expires: credential.expires,
  }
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

  const refresher = new OAuthRefresher({
    store: credentialStore,
    refresh: async (credential, signal) => {
      const oauth = models.getProvider(ANTHROPIC)?.auth.oauth
      if (!oauth) {
        throw new Error(`Provider ${ANTHROPIC} has no OAuth refresh`)
      }
      // pi-ai's OAuthCredential is structurally our OAuthCredential (type,
      // refresh, access, expires plus an open index signature).
      return oauth.refresh(credential as OAuthCredential, signal)
    },
    onDefinitiveFailure: (row, cause) => {
      const { credential } = row
      reLogin.push({
        provider: row.provider,
        ...(credential.type === 'oauth' && credential.email ? { email: credential.email } : {}),
        ...(credential.type === 'oauth' && credential.orgName
          ? { orgName: credential.orgName }
          : {}),
        cause,
      })
    },
  })

  /** Active account row for the provider (multi-account selection lands in #26). */
  function activeRow(provider: string): StoredAuthCredential | undefined {
    return credentialStore.listAuthCredentials(provider)[0]
  }

  async function swapIntoSlot(credential: Credential): Promise<void> {
    // modify is pi's only write path; the slot is rewritten every turn so
    // pi-ai always sees the active account's current credential.
    await slot.modify(ANTHROPIC, () => Promise.resolve(credential))
  }

  return {
    models,
    credentialStore,

    async listAccounts() {
      return credentialStore.listAuthCredentials().map(toProviderAccount)
    },

    async prepareTurn() {
      const row = activeRow(ANTHROPIC)
      if (!row) {
        return undefined
      }
      try {
        const refreshed = await refresher.refreshIfNeeded(row)
        await swapIntoSlot(refreshed.credential as Credential)
        return refreshed.credential as Credential
      } catch (error) {
        // A definitive failure soft-disables the row (reported through
        // reLoginAccounts) and the turn cannot run on a dead credential;
        // transient failures propagate to the caller.
        const stillActive = credentialStore
          .listAuthCredentials(ANTHROPIC)
          .some((candidate) => candidate.id === row.id)
        if (!stillActive) {
          return undefined
        }
        throw error
      }
    },

    async forceRefresh() {
      const row = activeRow(ANTHROPIC)
      if (!row) {
        throw new Error('No provider account to refresh')
      }
      const refreshed = await refresher.refreshById(row.id)
      await swapIntoSlot(refreshed.credential as Credential)
      return refreshed.credential as Credential
    },

    async login(interaction) {
      const credential = await models.login(ANTHROPIC, 'oauth', interaction)
      if (credential.type !== 'oauth') {
        throw new Error('OAuth login did not produce an OAuth credential')
      }
      const withIdentity = await applyAnthropicIdentity(credential, 'login')
      const rows = credentialStore.upsertAuthCredential(ANTHROPIC, withIdentity)
      const stored = rows.find((row) => row.credential.type === 'oauth')
      if (!stored) {
        throw new Error('Login did not produce a stored provider account')
      }
      // pi-ai already persisted the raw login credential into its slot;
      // rewrite it with the identity-enriched copy so both sides agree.
      await swapIntoSlot(withIdentity as Credential)
      reLogin.length = 0
      return toProviderAccount(stored)
    },

    async logout() {
      credentialStore.deleteAuthCredentials(ANTHROPIC, 'logout')
      await models.logout(ANTHROPIC)
      reLogin.length = 0
    },

    reLoginAccounts() {
      return [...reLogin]
    },
  }
}

export { createSession, type AgentSession, type ProviderAccount, type ReLoginAccount }
