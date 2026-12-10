import type { AuthCredentialStore } from '@moko/agent-auth'
import { createLearningStore, type LearningStore } from '@moko/learning'

import type { LoginRegistry } from './routes/auth/login.js'
import type { DetectToolchains, ExecutionSetupService } from './runner/execution-setup.js'
import { createExecutionSetup } from './runner/execution-setup.js'
import { createSession } from './session.js'
import type { AgentSession } from './session.js'

interface AgentEnv {
  session?: AgentSession
  credentialStore?: AuthCredentialStore
  learningStore?: LearningStore
  detectToolchains?: DetectToolchains
}

interface AgentServices {
  session: AgentSession
  login: LoginRegistry
  learning: LearningStore
  execution: ExecutionSetupService
}

function createAgentServices(env: AgentEnv = {}): AgentServices {
  const session = env.session ?? createSession({ credentialStore: env.credentialStore })
  const login: LoginRegistry = { current: undefined }
  const learning = env.learningStore ?? createLearningStore()
  const execution = createExecutionSetup(learning.execution, env.detectToolchains)
  return { session, login, learning, execution }
}

export { createAgentServices, type AgentEnv, type AgentServices }
