import { createAuthHandlers } from './routes/auth.js'
import type { AuthHandlers } from './routes/auth.js'
import { createChatHandlers } from './routes/chat.js'
import type { ChatHandlers } from './routes/chat.js'
import type { AgentServices } from './services.js'

interface Handlers {
  health: () => Response
  chat: ChatHandlers
  auth: AuthHandlers
}

/**
 * Builds the route handlers for the sidecar's HTTP surface from the shared
 * services. Called once by the composition root; every handler closes over
 * the injected services, so handlers carry no module-level state.
 *
 * @param {AgentServices} services - the shared per-process services
 * @returns {Handlers} the health, chat, and auth route handlers
 */
function createHandlers(services: AgentServices): Handlers {
  const { session, login } = services
  return {
    health: () => Response.json({ ok: true }),
    chat: createChatHandlers(session),
    auth: createAuthHandlers(session, login),
  }
}

export { createHandlers, type Handlers }
