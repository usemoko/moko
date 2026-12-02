import { createHash, timingSafeEqual } from 'node:crypto'

import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { HTTPException } from 'hono/http-exception'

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
 * Composition root: the single place where the sidecar's services are
 * constructed once per process and assembled with their environment.
 * Entry points must call this exactly once per process.
 *
 * @param {AgentEnv} [env] - the injected sidecar configuration
 * @returns the Hono app, ready to serve or exercise in-process
 */
function createAgentServer(env: AgentEnv = {}, transportToken?: string) {
  return createApp(createAgentServices(env), transportToken)
}

/**
 * Assembles the HTTP app from the shared services: the CORS middleware and
 * every route (health, chat CRUD + SSE, practice, Focus, projects, sources,
 * grounding confirmations, and the full auth surface) mounted on the
 * factory-created handler tuples. The routes are chained so the returned type
 * keeps every route's input/output inference — the gui's typed hono client
 * (`hc<AgentApp>`) reads the API surface straight off this type, and a
 * contract rename breaks the gui's typecheck. No widened `Hono` annotation is
 * allowed here: it would erase the route types.
 *
 * @param {AgentServices} services - the shared per-process services
 * @returns the Hono app, ready to serve or exercise in-process
 */
function createApp(services: AgentServices, transportToken?: string) {
  const handlers = createHandlers(services)
  const app = new Hono()

  app.use(
    '/*',
    cors({
      origin: GUI_WEBVIEW_ORIGINS,
      allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization'],
    }),
  )

  if (transportToken !== undefined) {
    const expected = createHash('sha256').update(transportToken).digest()
    app.use('/*', async (c, next) => {
      const header = c.req.header('Authorization')
      const presented = header?.startsWith('Bearer ')
        ? createHash('sha256').update(header.slice('Bearer '.length)).digest()
        : undefined
      if (presented === undefined || !timingSafeEqual(presented, expected)) {
        return c.json({ error: 'unauthorized' }, 401)
      }
      await next()
    })
  }

  // The arktype validator throws HTTPException 400 for malformed input; map
  // precisely that case onto the contract ErrorResponse envelope. Everything
  // else mirrors hono's default errorHandler: objects exposing a
  // `getResponse()` protocol (HTTPException of any other status included)
  // keep their own response, and unknown errors still log and return the
  // plain-text 500.
  app.onError((err, c) => {
    if (err instanceof HTTPException && err.status === 400) {
      return c.json({ error: err.message }, 400)
    }
    if ('getResponse' in err && typeof err.getResponse === 'function') {
      const res = err.getResponse()
      return c.newResponse(res.body, res)
    }
    console.error(err)
    return c.text('Internal Server Error', 500)
  })

  return app
    .get('/health', ...handlers.health)
    .get('/chats', ...handlers.chat.list)
    .post('/chats', ...handlers.chat.create)
    .get('/chats/:chatId', ...handlers.chat.get)
    .delete('/chats/:chatId', ...handlers.chat.delete)
    .get('/chats/:chatId/practice', ...handlers.chat.practice)
    .post('/chats/:chatId/practice/:problemId', ...handlers.chat.practiceAction)
    .get('/chats/:chatId/focus', ...handlers.focus.read)
    .get('/chats/:chatId/focus/attempts/:attemptId', ...handlers.focus.inspect)
    .post('/chats/:chatId/focus/refresh', ...handlers.focus.refresh)
    .post('/chat', ...handlers.chat.chat)
    .get('/projects', ...handlers.projects.list)
    .post('/projects/draft', ...handlers.projects.draft)
    .post('/projects', ...handlers.projects.create)
    .patch('/projects/:projectId', ...handlers.projects.update)
    .delete('/projects/:projectId', ...handlers.projects.delete)
    .post('/projects/:projectId/chats', ...handlers.projects.createChat)
    .get('/projects/:projectId/focus', ...handlers.focus.readProject)
    .get('/projects/:projectId/focus/attempts/:attemptId', ...handlers.focus.inspectProject)
    .post('/projects/:projectId/focus/refresh', ...handlers.focus.refreshProject)
    .get('/projects/:projectId/sources', ...handlers.sources.list)
    .post('/projects/:projectId/sources', ...handlers.sources.create)
    .post('/projects/:projectId/sources/preview', ...handlers.sources.preview)
    .delete('/projects/:projectId/sources/preview/:previewId', ...handlers.sources.discardPreview)
    .get('/projects/:projectId/sources/:sourceId', ...handlers.sources.get)
    .patch('/projects/:projectId/sources/:sourceId', ...handlers.sources.patch)
    .delete('/projects/:projectId/sources/:sourceId', ...handlers.sources.delete)
    .post('/projects/:projectId/sources/:sourceId/refresh', ...handlers.sources.refresh)
    .post('/projects/:projectId/grounding-confirmations', ...handlers.grounding.confirm)
    .get('/auth/status', ...handlers.auth.status)
    .get('/auth/providers', ...handlers.auth.providers)
    .get('/auth/models', ...handlers.auth.models)
    .post('/auth/selection', ...handlers.auth.selection)
    .post('/auth/logout', ...handlers.auth.logout)
    .post('/auth/accounts/delete', ...handlers.auth.deleteAccount)
    .post('/auth/login', ...handlers.auth.login)
    .post('/auth/login/paste', ...handlers.auth.loginPaste)
    .post('/auth/login/select', ...handlers.auth.loginSelect)
    .post('/auth/login/cancel', ...handlers.auth.loginCancel)
}

type AgentApp = ReturnType<typeof createApp>

export { createAgentServer, createApp, GUI_WEBVIEW_ORIGINS }
export type { AgentApp }
