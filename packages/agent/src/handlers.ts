import { HealthResponse } from '@moko/agent-contract'

import { createAuthHandlers } from './routes/auth.js'
import { createChatHandlers } from './routes/chat.js'
import { createFocusHandlers } from './routes/focus.js'
import { createGroundingHandlers } from './routes/grounding.js'
import { createProjectSourceHandlers } from './routes/project-sources.js'
import { createProjectHandlers } from './routes/projects.js'
import { checked, factory } from './routes/shared.js'
import type { AgentServices } from './services.js'

/**
 * Builds the route handlers for the sidecar's HTTP surface from the shared
 * services. Called once by the composition root; every handler tuple closes
 * over the injected services, so handlers carry no module-level state. The
 * returned tuples carry their input/output types (the arktype validators run
 * inside them), so the composition root's chained route registration
 * preserves the app's full type for the gui's typed client.
 *
 * @param {AgentServices} services - the shared per-process services
 * @returns health, chat (+ practice), focus, auth, projects, sources, grounding
 */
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
  }
}

export { createHandlers }
