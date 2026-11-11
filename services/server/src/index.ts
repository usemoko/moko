import type { EvlogVariables } from 'evlog/hono'
import { evlog } from 'evlog/hono'
import type { Context } from 'hono'
import { Hono } from 'hono'
import { cors } from 'hono/cors'

import { createContext } from './context'
import { ENV } from './env.server'
import { apiHandler, identifyUser, rpcHandler } from './handlers'
import { createAuth } from './services'

const app = new Hono<EvlogVariables>()

app.use(evlog())
// oxlint-disable-next-line promise/prefer-await-to-callbacks
app.use('*', async (c, next) => {
  await identifyUser(c.get('log'), c.req.raw.headers, c.req.path)
  return next()
})

app.use(
  '/*',
  cors({
    origin: ENV.CORS_ORIGIN,
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
  }),
)

app.on(['POST', 'GET'], '/api/auth/*', async (c) => {
  const auth = await createAuth()
  return auth.handler(c.req.raw)
})

// oxlint-disable-next-line promise/prefer-await-to-callbacks
app.use('/*', async (c, next) => {
  const context = await createContext({ context: c })

  const rpcResult = await rpcHandler.handle(c.req.raw, {
    prefix: '/rpc',
    context,
  })

  if (rpcResult.matched) {
    return c.newResponse(rpcResult.response.body, rpcResult.response)
  }

  const apiResult = await apiHandler.handle(c.req.raw, {
    prefix: '/api-reference',
    context,
  })

  if (apiResult.matched) {
    return c.newResponse(apiResult.response.body, apiResult.response)
  }

  return next()
})

const health = (c: Context) => c.text('OK')

app.get('/', health)

export default app
