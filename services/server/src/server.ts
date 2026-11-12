import type { EvlogVariables } from 'evlog/hono'
import { evlog } from 'evlog/hono'
import type { Context as HonoContext } from 'hono'
import { Hono } from 'hono'
import { cors } from 'hono/cors'

import { createContext } from './context'
import type { Handlers } from './handlers'
import { createHandlers } from './handlers'
import type { ServerEnv, ServerServices } from './services'
import { createServices } from './services'

/**
 * Composition root: the single place where the server's modules are
 * constructed once per process and assembled with their environment and
 * dependencies. Builds the per-process singletons (db, auth) from the
 * injected env and returns the Hono app serving them. Entry points must call
 * this exactly once per process.
 *
 * @param {ServerEnv} env - the injected server configuration
 * @returns {Hono} the Hono app
 */
function createServer(env: ServerEnv) {
  return createApp(createServices(env))
}

/**
 * Assembles the HTTP app from the shared services. Exposed for the local
 * entry point, which also needs direct access to the services (e.g. to run
 * local SQLite migrations before serving).
 *
 * @param {ServerServices} services - the shared per-process services
 * @returns {Hono} the Hono app
 */
function createApp(services: ServerServices) {
  const { env } = services
  const handlers = createHandlers(services)

  const app = new Hono<EvlogVariables>()

  app.use(evlog())
  // oxlint-disable-next-line promise/prefer-await-to-callbacks
  app.use('*', async (c, next) => {
    await handlers.identifyUser(c.get('log'), c.req.raw.headers, c.req.path)
    return next()
  })

  app.use(
    '/*',
    cors({
      origin: env.CORS_ORIGIN,
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization'],
      credentials: true,
    }),
  )

  app.on(['POST', 'GET'], '/api/auth/*', (c) => services.auth.handler(c.req.raw))

  app.use('/*', async (c, next) => {
    const handled = await tryHandleApi(services, handlers, c)
    if (handled) {
      return handled
    }
    return next()
  })

  app.get('/', (c: HonoContext) => c.text('OK'))

  return app
}

async function tryHandleApi(
  services: ServerServices,
  handlers: Handlers,
  c: HonoContext,
): Promise<Response | undefined> {
  const context = await createContext(services, c)

  const rpcResult = await handlers.rpcHandler.handle(c.req.raw, {
    prefix: '/rpc',
    context,
  })

  if (rpcResult.matched) {
    return c.newResponse(rpcResult.response.body, rpcResult.response)
  }

  const apiResult = await handlers.apiHandler.handle(c.req.raw, {
    prefix: '/api-reference',
    context,
  })

  if (apiResult.matched) {
    return c.newResponse(apiResult.response.body, apiResult.response)
  }
}

/**
 * The composed HTTP app. Named here — at the module that builds it — so
 * entry points and tests can depend on the type without re-deriving it.
 */
type App = Hono<EvlogVariables>

export { createApp, createServer, type App }
