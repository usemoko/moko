import { appRouter } from '@moko/api/routers/index'
import { OpenAPIHandler } from '@orpc/openapi/fetch'
import { OpenAPIReferencePlugin } from '@orpc/openapi/plugins'
import { onError } from '@orpc/server'
import { RPCHandler } from '@orpc/server/fetch'
import { ZodToJsonSchemaConverter } from '@orpc/zod/zod4'
import { initLogger } from 'evlog'
import type { BetterAuthInstance } from 'evlog/better-auth'
import { createAuthMiddleware } from 'evlog/better-auth'

import { createAuth } from './services'

initLogger({
  env: { service: 'moko-server' },
})

function logError(error: unknown) {
  console.error(error)
}

const auth = (await createAuth()) as BetterAuthInstance

// oxlint-disable-next-line eslint/new-cap
const identifyUser = createAuthMiddleware(auth, {
  exclude: ['/api/auth/**'],
  maskEmail: true,
})

const apiHandler = new OpenAPIHandler(appRouter, {
  plugins: [
    new OpenAPIReferencePlugin({
      schemaConverters: [new ZodToJsonSchemaConverter()],
    }),
  ],
  interceptors: [onError(logError)],
})

const rpcHandler = new RPCHandler(appRouter, {
  interceptors: [onError(logError)],
})

export { apiHandler, identifyUser, rpcHandler }
