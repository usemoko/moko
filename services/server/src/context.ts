import type { Context as ApiContext } from '@moko/api/context'
import type { Context as HonoContext } from 'hono'

import { createAuth, getDb } from './services'

interface CreateContextOptions {
  context: HonoContext
}

async function createContext({ context }: CreateContextOptions): Promise<ApiContext> {
  const db = await getDb()
  const auth = await createAuth(db)
  const session = await auth.api.getSession({
    headers: context.req.raw.headers,
  })
  return {
    db,
    session,
  }
}

type Context = Awaited<ReturnType<typeof createContext>>

export { createContext, type Context, type CreateContextOptions }
