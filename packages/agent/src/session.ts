import { createModels, InMemoryCredentialStore } from '@earendil-works/pi-ai'
import { createCredentialStore, installKimiFingerprintFetch } from '@moko/agent-auth'
import type { AuthCredentialStore } from '@moko/agent-auth'

import { deleteAccount, listAccounts } from './session/accounts.js'
import { listAvailableModels } from './session/catalog.js'
import { buildRefresher, login, logout } from './session/login.js'
import { listProviderOptions, registerProviders } from './session/providers.js'
import { getActiveSelection, setActiveSelection } from './session/selection.js'
import { forceRefresh, prepareTurn } from './session/turn.js'
import type { AgentSession, SessionContext } from './session/types.js'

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
  const refresher = buildRefresher({ models, store: credentialStore })
  const ctx: SessionContext = { models, credentialStore, slot, refresher }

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
    reLoginAccounts: () => credentialStore.listReLoginAccounts(),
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
