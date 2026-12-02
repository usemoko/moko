import type { AuthCredentialStore } from '@moko/agent-auth'
import { createLearningStore, type LearningStore } from '@moko/learning'

import type { LoginRegistry } from './routes/auth/login.js'
import { createSession } from './session.js'
import type { AgentSession } from './session.js'

interface AgentEnv {
  session?: AgentSession
  credentialStore?: AuthCredentialStore
  learningStore?: LearningStore
}

interface AgentServices {
  session: AgentSession
  login: LoginRegistry
  learning: LearningStore
}

function createAgentServices(env: AgentEnv = {}): AgentServices {
  const session = env.session ?? createSession({ credentialStore: env.credentialStore })
  const login: LoginRegistry = { current: undefined }
  const learning = env.learningStore ?? createLearningStore()
  return { session, login, learning }
}

export { createAgentServices, type AgentEnv, type AgentServices }
