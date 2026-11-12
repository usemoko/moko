import type { Session } from '@moko/auth'
import type { Database } from '@moko/db'
import type { Context as HonoContext } from 'hono'

import type { ServerServices } from './services'

export interface Context {
  session: Session | null
  db: Database
}

async function createContext(services: ServerServices, context: HonoContext): Promise<Context> {
  const session = await services.auth.api.getSession({
    headers: context.req.raw.headers,
  })
  return {
    db: services.db,
    session,
  }
}

export { createContext }
