import { experimental_ArkTypeToJsonSchemaConverter } from '@orpc/arktype'
import { OpenAPIHandler } from '@orpc/openapi/fetch'
import { OpenAPIReferencePlugin } from '@orpc/openapi/plugins'
import { onError } from '@orpc/server'
import { RPCHandler } from '@orpc/server/fetch'
import { initLogger } from 'evlog'
import type { BetterAuthInstance } from 'evlog/better-auth'
import { createAuthMiddleware } from 'evlog/better-auth'

import { createRouter } from './router'
import type { ServerServices } from './services'

initLogger({
  env: { service: 'moko-server' },
})

function logError(error: unknown) {
  console.error(error)
}

/**
 * Builds the oRPC fetch handlers for the app's implemented router. Called
 * once by the composition root with the shared services.
 *
 * @param {ServerServices} services - the shared per-process services
 * @returns {Handlers} the RPC/OpenAPI handlers and the user-identification middleware
 */
function createHandlers(services: ServerServices) {
  const appRouter = createRouter()

  // oxlint-disable-next-line eslint/new-cap
  const identifyUser = createAuthMiddleware(services.auth as BetterAuthInstance, {
    exclude: ['/api/auth/**'],
    maskEmail: true,
  })

  const apiHandler = new OpenAPIHandler(appRouter, {
    plugins: [
      new OpenAPIReferencePlugin({
        // oxlint-disable-next-line eslint/new-cap
        schemaConverters: [new experimental_ArkTypeToJsonSchemaConverter()],
      }),
    ],
    interceptors: [onError(logError)],
  })

  const rpcHandler = new RPCHandler(appRouter, {
    interceptors: [onError(logError)],
  })

  return { apiHandler, identifyUser, rpcHandler }
}

type Handlers = ReturnType<typeof createHandlers>

export { createHandlers, type Handlers }
