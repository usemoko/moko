import { Hono } from 'hono'
import { cors } from 'hono/cors'

import { createHandlers } from './handlers.js'
import type { AgentEnv, AgentServices } from './services.js'
import { createAgentServices } from './services.js'

/**
 * Origins the gui webview loads from: the Vite dev server (`tauri dev`) and
 * the Tauri production origins (macOS/Linux, Windows). All are cross-origin
 * to the sidecar, so each needs CORS to read sidecar responses.
 */
const GUI_WEBVIEW_ORIGINS = ['http://localhost:1420', 'tauri://localhost', 'http://tauri.localhost']

/**
 * The composed HTTP app. Named here — at the module that builds it — so
 * entry points and tests can depend on the type without re-deriving it.
 */
type AgentApp = Hono

/**
 * Composition root: the single place where the sidecar's services are
 * constructed once per process and assembled with their environment.
 * Entry points must call this exactly once per process.
 *
 * @param {AgentEnv} [env] - the injected sidecar configuration
 * @returns {AgentApp} the Hono app, ready to serve or exercise in-process
 */
function createAgentServer(env: AgentEnv = {}): AgentApp {
  return createApp(createAgentServices(env))
}

/**
 * Assembles the HTTP app from the shared services: the CORS middleware and
 * every route (health, chat SSE, and the full auth surface) mounted on the
 * factory-created handlers.
 *
 * @param {AgentServices} services - the shared per-process services
 * @returns {AgentApp} the Hono app, ready to serve or exercise in-process
 */
function createApp(services: AgentServices): AgentApp {
  const app = new Hono()
  const handlers = createHandlers(services)

  app.use(
    '/*',
    cors({
      origin: GUI_WEBVIEW_ORIGINS,
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['Content-Type'],
    }),
  )

  app.get('/health', handlers.health)
  app.post('/chat', handlers.chat.chat)

  app.get('/auth/status', handlers.auth.status)
  app.get('/auth/providers', handlers.auth.providers)
  app.get('/auth/models', handlers.auth.models)
  app.post('/auth/selection', handlers.auth.selection)
  app.post('/auth/logout', handlers.auth.logout)
  app.post('/auth/accounts/delete', handlers.auth.deleteAccount)
  app.post('/auth/login', handlers.auth.login)
  app.post('/auth/login/paste', handlers.auth.loginPaste)
  app.post('/auth/login/select', handlers.auth.loginSelect)
  app.post('/auth/login/cancel', handlers.auth.loginCancel)

  return app
}

export { createAgentServer, createApp, GUI_WEBVIEW_ORIGINS }
export type { AgentApp }
