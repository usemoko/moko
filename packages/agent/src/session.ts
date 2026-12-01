import { createModels, InMemoryCredentialStore } from '@earendil-works/pi-ai'
import { createCredentialStore, installKimiFingerprintFetch } from '@moko/agent-auth'
import type { AuthCredentialStore } from '@moko/agent-auth'

import { deleteAccount, listAccounts } from './session/accounts.js'
import { listAvailableModels } from './session/catalog.js'
import { buildRefresher, login, logout } from './session/login.js'
import { listProviderOptions, registerProviders } from './session/providers.js'
import { getActiveSelection, setActiveSelection } from './session/selection.js'
import { forceRefresh, prepareTurn } from './session/turn.js'
import type { AgentSession, ReLoginAccount, SessionContext } from './session/types.js'

/**
 * Provider account session layer for the sidecar (spec #21, tickets #25/#26/#28/#29).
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
 * - The vendored OAuth refresher (session-login.ts) refreshes expired access
 *   tokens transparently before the provider call and persists rotations
 *   back into the credential store; a definitive failure (`invalid_grant`)
 *   soft-disables the row and is surfaced as a re-login state through
 *   `/auth/status`.
 * - The *active model selection* — the global (provider, account, model)
 *   triple — is persisted in the store's settings row, resolved here (the
 *   persisted triple, else the single-account default), and applied to the
 *   next turn of any conversation. Accounts are referenced publicly by their
 *   identity key, never by credential-store row id.
 *
 * The implementation is split by concern across sibling modules:
 * - `session/types.ts` — the public session surface and shared context.
 * - `session/accounts.ts` — account rows, keys, and the account listing.
 * - `session/selection.ts` — resolving and persisting the active selection.
 * - `session/catalog.ts` — the picker catalog (per-provider model lookups).
 * - `session/turn.ts` — per-turn credential injection and the 401 refresh.
 * - `session/login.ts` — the OAuth refresher, login, and logout.
 */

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
  registerProviders(models)
  // pi-ai's Kimi flow sends no fingerprint headers and exposes no header
  // seam; the wrapper injects the vendored KimiCLI-compatible X-Msh-* set
  // (persisted device UUID included) on Kimi OAuth traffic. It consults the
  // credential store per request so Kimi For Coding API-key turns skip the
  // spoofed identity and go out under the tool's real identity (ticket #78).
  installKimiFingerprintFetch({ credentialStore })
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
    login: (loginOptions) => login(ctx, loginOptions),
    deleteAccount: (provider, account) => deleteAccount(ctx, provider, account),
    logout: (provider) => logout(ctx, provider),
    listProviders: () => Promise.resolve(listProviderOptions(models)),
    reLoginAccounts: () => [...ctx.reLogin],
  }
}

export { createSession }
export type {
  ActiveModelSelection,
  AgentSession,
  LoginOptions,
  ProviderAccount,
  ProviderDescriptor,
  ProviderModels,
  ReLoginAccount,
  TurnPreparation,
} from './session/types.js'
