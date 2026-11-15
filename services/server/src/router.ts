import { appContract } from '@moko/contract'
import { user } from '@moko/db/schema/auth'
import { ORPCError, implement } from '@orpc/server'

import type { Context } from './context'
import { listMyRoadmaps, listRoadmaps, visitTopic } from './roadmap/enrollment'
import { getRoadmapProgress, setTopicProgress } from './roadmap/progress'
import { getRoadmapTree } from './roadmap/tree'

const impl = implement(appContract).$context<Context>()

// oxlint-disable-next-line eslint/require-await -- oRPC middleware contract
const requireAuth = impl.middleware(async ({ context, next }) => {
  if (!context.session?.user) {
    throw new ORPCError('UNAUTHORIZED')
  }
  return next({
    context: {
      session: context.session,
    },
  })
})

/**
 * Implements {@link appContract} via the oRPC implementer: contract drift
 * (missing/extra procedures, wrong handler types) is a compile error.
 *
 * @returns {import('@orpc/server').Router<typeof appContract, Context>} the implemented router
 */
function createRouter() {
  return impl.router({
    // oxlint-disable-next-line eslint/require-await
    healthCheck: impl.healthCheck.handler(async (): Promise<'OK'> => 'OK'),
    // oxlint-disable-next-line eslint/require-await
    privateData: impl.privateData.use(requireAuth).handler(async ({ context }) => ({
      message: 'This is private',
      user: context.session.user,
    })),
    userCount: impl.userCount.handler(async ({ context }) => {
      const count = await context.db.$count(user)
      return { count }
    }),
    // oxlint-disable-next-line eslint/require-await
    listRoadmaps: impl.listRoadmaps.handler(async ({ context }) =>
      // oxlint-disable-next-line unicorn/no-null -- anonymous callers pass null to the service
      listRoadmaps(context.db, context.session?.user.id ?? null),
    ),
    getRoadmapTree: impl.getRoadmapTree
      // oxlint-disable-next-line eslint/require-await -- oRPC handler contract
      .handler(async ({ context, input }) => getRoadmapTree(context.db, input.slug)),
    getRoadmapProgress: impl.getRoadmapProgress
      .use(requireAuth)
      // oxlint-disable-next-line eslint/require-await -- oRPC handler contract
      .handler(async ({ context, input }) =>
        getRoadmapProgress(context.db, context.session.user.id, input.roadmapId),
      ),
    setTopicProgress: impl.setTopicProgress
      .use(requireAuth)
      // oxlint-disable-next-line eslint/require-await -- oRPC handler contract
      .handler(async ({ context, input }) =>
        setTopicProgress(context.db, context.session.user.id, input),
      ),
    visitTopic: impl.visitTopic
      .use(requireAuth)
      // oxlint-disable-next-line eslint/require-await -- oRPC handler contract
      .handler(async ({ context, input }) =>
        visitTopic(context.db, context.session.user.id, input.topicId),
      ),
    listMyRoadmaps: impl.listMyRoadmaps
      .use(requireAuth)
      // oxlint-disable-next-line eslint/require-await -- oRPC handler contract
      .handler(async ({ context }) => listMyRoadmaps(context.db, context.session.user.id)),
  })
}

export { createRouter }
