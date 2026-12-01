import type { AuthCredentialStore } from '@moko/agent-auth'
import { createLearningStore, type LearningStore } from '@moko/learning'

import type { LoginRegistry } from './routes/auth/login.js'
import { createSession } from './session.js'
import type { AgentSession } from './session.js'

/**
 * Injected sidecar configuration. All configuration arrives as an explicit
 * factory parameter — no module outside the composition root reads a runtime
 * env global. The credential store path itself stays inside
 * `createCredentialStore` (`MOKO_CREDENTIAL_STORE_PATH` for tests and local
 * mode, else the platform app-data dir). The learning store path stays inside
 * `createLearningStore` (`MOKO_LEARNING_STORE_PATH` or an explicit override).
 */
interface AgentEnv {
  /** Session override (tests); defaults to a fresh session over the SQLite credential store. */
  session?: AgentSession
  /** Credential store override (tests); defaults to the env-overridden or platform app-data database. */
  credentialStore?: AuthCredentialStore
  /**
   * Learning store override (tests); defaults to `createLearningStore()` over
   * the env-overridden or platform app-data `learning.db`.
   */
  learningStore?: LearningStore
}

interface AgentServices {
  session: AgentSession
  /** One-login-at-a-time registry shared by the login SSE stream and its answer/cancel endpoints. */
  login: LoginRegistry
  /** Sidecar-owned standalone chat store (spec #85). */
  learning: LearningStore
}

/**
 * Service factory: builds the per-process singletons (the credential
 * session, the login registry, and the learning store) from injected env.
 * Called by the composition root (`createAgentServer` in `server.ts`) so
 * every entry point shares one construction path.
 *
 * @param {AgentEnv} [env] - the injected sidecar configuration
 * @returns {AgentServices} the shared per-process services
 */
function createAgentServices(env: AgentEnv = {}): AgentServices {
  const session = env.session ?? createSession({ credentialStore: env.credentialStore })
  const login: LoginRegistry = { current: undefined }
  const learning = env.learningStore ?? createLearningStore()
  return { session, login, learning }
}

export { createAgentServices, type AgentEnv, type AgentServices }
