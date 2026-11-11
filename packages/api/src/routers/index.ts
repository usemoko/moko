import type { RouterClient } from '@orpc/server'

import { protectedProcedure, publicProcedure } from '../index'

export const appRouter = {
  healthCheck: publicProcedure.handler(() => 'OK'),
  privateData: protectedProcedure.handler(({ context }) => ({
    message: 'This is private',
    user: context.session?.user,
  })),
}

type AppRouter = typeof appRouter
type AppRouterClient = RouterClient<typeof appRouter>

export type { AppRouter, AppRouterClient }
