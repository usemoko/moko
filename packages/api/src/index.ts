import { ORPCError, os } from '@orpc/server'

import type { Context } from './context'

const o = os.$context<Context>()

const publicProcedure = o

const requireAuth = o.middleware(
  // oxlint-disable-next-line eslint/require-await
  async ({ context, next }) => {
    if (!context.session?.user) {
      throw new ORPCError('UNAUTHORIZED')
    }
    return next({
      context: {
        session: context.session,
      },
    })
  },
)

const protectedProcedure = publicProcedure.use(requireAuth)

export { o, protectedProcedure, publicProcedure }
