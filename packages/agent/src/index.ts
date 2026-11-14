import { Hono } from 'hono'
import { cors } from 'hono/cors'

import { registerAuthRoutes } from './routes/auth.js'
import { registerChatRoutes } from './routes/chat.js'
import { createSession } from './session.js'
import type { AgentSession } from './session.js'

export type AgentApp = Hono

/**
 * Origins the gui webview loads from: the Vite dev server (`tauri dev`) and
 * the Tauri production origins (macOS/Linux, Windows). All are cross-origin
 * to the sidecar, so each needs CORS to read sidecar responses.
 */
const GUI_WEBVIEW_ORIGINS = ['http://localhost:1420', 'tauri://localhost', 'http://tauri.localhost']

/**
 * UI-agnostic HTTP surface of the @moko/agent sidecar.
 *
 * @param {object} [options] - optional dependencies.
 * @param {AgentSession} [options.session] - credential session to serve;
 *   defaults to a fresh session over the SQLite credential store (path from
 *   `MOKO_CREDENTIAL_STORE_PATH`, else the platform app-data dir).
 * @returns {AgentApp} the Hono app, ready to serve or exercise in-process.
 */
function createAgentApp(options?: { session?: AgentSession }): AgentApp {
  const app = new Hono()
  const session = options?.session ?? createSession()

  app.use(
    '/*',
    cors({
      origin: GUI_WEBVIEW_ORIGINS,
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['Content-Type'],
    }),
  )

  app.get('/health', (c) => c.json({ ok: true }))

  registerAuthRoutes(app, session)
  registerChatRoutes(app, session)

  return app
}

export { createAgentApp, GUI_WEBVIEW_ORIGINS }
export {
  createSession,
  type ActiveModelSelection,
  type AgentSession,
  type ProviderAccount,
  type ProviderDescriptor,
  type ProviderModels,
  type ReLoginAccount,
  type TurnPreparation,
} from './session.js'
