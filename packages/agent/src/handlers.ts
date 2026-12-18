import { HealthResponse } from '@moko/agent-contract'

import { createPathDrafter } from './drafting/drafter.js'
import { createDirectionPlanner } from './drafting/planning.js'
import { createPolicyGenerator } from './policy-generation.js'
import { createAdaptationHandlers } from './routes/adaptation.js'
import { createAuthHandlers } from './routes/auth.js'
import { createChatSharingHandlers } from './routes/chat-sharing.js'
import { createChatHandlers } from './routes/chat.js'
import { createDirectionHandlers } from './routes/direction.js'
import { createExecutionSetupHandlers } from './routes/execution-setup.js'
import { createFocusHandlers } from './routes/focus.js'
import { createGroundingHandlers } from './routes/grounding.js'
import { createIndependenceHandlers } from './routes/independence.js'
import { createPolicyHandlers } from './routes/policy.js'
import { createPracticeTestHandlers } from './routes/practice-tests.js'
import { createPredictionCheckHandlers } from './routes/prediction-checks.js'
import { createProfileHandlers } from './routes/profile.js'
import { createProjectRepoHandlers } from './routes/project-repo.js'
import { createProjectSourceHandlers } from './routes/project-sources.js'
import { createProjectHandlers } from './routes/projects.js'
import { checked, factory } from './routes/shared.js'
import { createTeachingHandlers } from './routes/teaching.js'
import type { AgentServices } from './services.js'

function createHandlers(services: AgentServices) {
  const { session, login, learning, execution, searchRoutes } = services
  const generator = createPolicyGenerator(session, learning)
  const drafter = createPathDrafter(
    session,
    learning,
    searchRoutes === undefined ? {} : { searchRoutes },
  )
  const planner = createDirectionPlanner(session, learning, drafter)
  return {
    health: factory.createHandlers((c) => c.json(checked(HealthResponse, { ok: true }))),
    chat: createChatHandlers(session, learning, generator, execution, drafter, planner),
    practiceTests: createPracticeTestHandlers(learning, execution),
    predictionChecks: createPredictionCheckHandlers(learning, execution),
    focus: createFocusHandlers(session, learning),
    auth: createAuthHandlers(session, login),
    projects: createProjectHandlers(session, learning, generator, drafter, planner),
    direction: createDirectionHandlers(learning, drafter, planner),
    sources: createProjectSourceHandlers(learning),
    grounding: createGroundingHandlers(learning, generator),
    teaching: createTeachingHandlers(),
    profile: createProfileHandlers(learning),
    adaptation: createAdaptationHandlers(learning),
    policy: createPolicyHandlers(learning),
    execution: createExecutionSetupHandlers(execution),
    chatSharing: createChatSharingHandlers(learning),
    independence: createIndependenceHandlers(learning),
    repo: createProjectRepoHandlers(learning),
  }
}

export { createHandlers }
