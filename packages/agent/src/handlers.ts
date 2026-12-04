import { HealthResponse } from '@moko/agent-contract'

import { createAdaptationHandlers } from './routes/adaptation.js'
import { createAuthHandlers } from './routes/auth.js'
import { createChatHandlers } from './routes/chat.js'
import { createFocusHandlers } from './routes/focus.js'
import { createGroundingHandlers } from './routes/grounding.js'
import { createPolicyHandlers } from './routes/policy.js'
import { createProfileHandlers } from './routes/profile.js'
import { createProjectSourceHandlers } from './routes/project-sources.js'
import { createProjectHandlers } from './routes/projects.js'
import { checked, factory } from './routes/shared.js'
import { createTeachingHandlers } from './routes/teaching.js'
import type { AgentServices } from './services.js'

function createHandlers(services: AgentServices) {
  const { session, login, learning } = services
  return {
    health: factory.createHandlers((c) => c.json(checked(HealthResponse, { ok: true }))),
    chat: createChatHandlers(session, learning),
    focus: createFocusHandlers(session, learning),
    auth: createAuthHandlers(session, login),
    projects: createProjectHandlers(session, learning),
    sources: createProjectSourceHandlers(learning),
    grounding: createGroundingHandlers(learning),
    teaching: createTeachingHandlers(),
    profile: createProfileHandlers(learning),
    adaptation: createAdaptationHandlers(learning),
    policy: createPolicyHandlers(learning),
  }
}

export { createHandlers }
