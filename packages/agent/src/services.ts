import type { AuthCredentialStore } from '@moko/agent-auth'

import type { LoginRegistry } from './routes/auth/login.js'
import { createSession } from './session.js'
import type { AgentSession } from './session.js'

/**
 * Injected sidecar configuration. All configuration arrives as an explicit
 * factory parameter — no module outside the composition root reads a runtime
 * env global. The credential store path itself stays inside
 * `createCredentialStore` (`MOKO_CREDENTIAL_STORE_PATH` for tests and local
 * mode, else the platform app-data dir).
 */
interface AgentEnv {
  /** Session override (tests); defaults to a fresh session over the SQLite credential store. */
  session?: AgentSession
  /** Credential store override (tests); defaults to the env-overridden or platform app-data database. */
  credentialStore?: AuthCredentialStore
}

interface AgentServices {
  session: AgentSession
  /** One-login-at-a-time registry shared by the login SSE stream and its answer/cancel endpoints. */
  login: LoginRegistry
}

/**
 * Service factory: builds the per-process singletons (the credential
 * session and the login registry) from injected env. Called by the
 * composition root (`createAgentServer` in `server.ts`) so every entry
 * point shares one construction path.
 *
 * @param {AgentEnv} [env] - the injected sidecar configuration
 * @returns {AgentServices} the shared per-process services
 */
function createAgentServices(env: AgentEnv = {}): AgentServices {
  const session = env.session ?? createSession({ credentialStore: env.credentialStore })
  const login: LoginRegistry = { current: undefined }
  return { session, login }
}

export { createAgentServices, type AgentEnv, type AgentServices }
