import { Hono } from 'hono'

import { registerAuthRoutes } from './routes/auth.js'
import { registerChatRoutes } from './routes/chat.js'
import { createSession } from './session.js'
import type { AgentSession } from './session.js'

export type AgentApp = Hono

/**
 * UI-agnostic HTTP surface of the @moko/agent sidecar.
 *
 * @param {object} [options] - optional dependencies.
 * @param {AgentSession} [options.session] - credential session to serve;
 *   defaults to a fresh in-memory session (memory-only custody, never
 *   auth.json).
 * @returns {AgentApp} the Hono app, ready to serve or exercise in-process.
 */
export function createAgentApp(options?: { session?: AgentSession }): AgentApp {
  const app = new Hono()
  const session = options?.session ?? createSession()

  app.get('/health', (c) => c.json({ ok: true }))

  registerAuthRoutes(app, session)
  registerChatRoutes(app, session)

  return app
}

export { createSession } from './session.js'
export type { AgentSession, CredentialWriteListener } from './session.js'
