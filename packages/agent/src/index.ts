import { Hono } from 'hono'
import { cors } from 'hono/cors'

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

  // The gui webview (Vite dev origin / Tauri origins) is cross-origin to the
  // sidecar, so the browser needs CORS headers to read any response.
  app.use(
    '*',
    cors({
      origin: ['http://localhost:1420', 'tauri://localhost', 'http://tauri.localhost'],
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['Content-Type'],
    }),
  )

  app.get('/health', (c) => c.json({ ok: true }))

  registerAuthRoutes(app, session)
  registerChatRoutes(app, session)

  return app
}

export { createSession } from './session.js'
export type { AgentSession, CredentialWriteListener } from './session.js'
