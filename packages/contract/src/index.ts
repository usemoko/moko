import type { ContractRouterClient } from '@orpc/contract'
import { oc } from '@orpc/contract'
import { scope, type } from 'arktype'

/**
 * Pure oRPC contract shared by the server (implementation) and the GUI
 * (typed client). This package must stay free of server-only dependencies so
 * importing it from the client can never leak server code into the bundle.
 */

const healthCheckContract = oc.input(type({})).output(type('"OK"'))

const privateDataContract = oc
  .input(type({}))
  .output(type({ message: 'string', user: type('unknown | null') }))

const userCountContract = oc.input(type({})).output(type({ count: 'number' }))

// --- Roadmaps (see packages/db/GLOSSARY.md for the domain vocabulary) ---

const topicStatusSchema = type("'in_progress' | 'completed'")

const enrollmentSummarySchema = type({
  completedTopics: 'number',
  lastVisitedTopicId: 'string | null',
})

/** Roadmap meta shape, shared verbatim by the list/tree/enrollment outputs. */
const roadmapMetaDefinition = {
  id: 'string',
  slug: 'string',
  title: 'string',
  description: 'string',
} as const

const roadmapMetaSchema = type(roadmapMetaDefinition)

const roadmapSummarySchema = type({
  ...roadmapMetaDefinition,
  /** Count of real topics (sections excluded) in the roadmap. */
  topicCount: 'number',
  /** The caller's enrollment summary; null when not enrolled or anonymous. */
  enrollment: enrollmentSummarySchema.or('null'),
})

const roadmapGraph = scope({
  Resource: {
    id: 'string',
    title: 'string',
    url: 'string',
    type: "'article' | 'video' | 'docs' | 'course' | 'official'",
    sortOrder: 'number',
  },
  TopicNode: {
    id: 'string',
    parentId: 'string | null',
    type: "'section' | 'topic'",
    title: 'string',
    content: 'string | null',
    sortOrder: 'number',
    unlockRule: "'always' | 'previous_sibling'",
    completionRule: "'self' | 'children_all' | 'children_count'",
    completionRuleCount: 'number | null',
    resources: 'Resource[]',
    children: 'TopicNode[]',
  },
}).export()

const listRoadmapsContract = oc
  .input(type({}))
  .output(type({ roadmaps: roadmapSummarySchema.array() }))

const getRoadmapTreeContract = oc.input(type({ slug: 'string' })).output(
  type({
    roadmap: roadmapMetaSchema,
    topics: roadmapGraph.TopicNode.array(),
  }),
)

const topicProgressEntrySchema = type({
  topicId: 'string',
  status: topicStatusSchema.or('null'),
  /** Epoch milliseconds; set iff status is 'completed'. */
  completedAt: 'number | null',
  /** Server-computed from the topic's unlock rule and current progress. */
  locked: 'boolean',
  lockReason: "'previous_sibling_incomplete' | null",
})

const getRoadmapProgressContract = oc.input(type({ roadmapId: 'string' })).output(
  type({
    /** One entry per real topic (sections excluded), ordered by tree position. */
    topics: topicProgressEntrySchema.array(),
    completedTopics: 'number',
    totalTopics: 'number',
    lastVisitedTopicId: 'string | null',
  }),
)

const setTopicProgressContract = oc
  .input(
    type({
      topicId: 'string',
      /** 'not_started' clears the progress row (un-marks the topic). */
      status: "'in_progress' | 'completed' | 'not_started'",
    }),
  )
  .output(
    type({
      topicId: 'string',
      status: topicStatusSchema.or('null'),
      completedAt: 'number | null',
    }),
  )

const visitTopicContract = oc
  .input(type({ topicId: 'string' }))
  .output(type({ roadmapId: 'string', lastVisitedTopicId: 'string' }))

const myEnrollmentSchema = type({
  roadmap: roadmapMetaSchema,
  completedTopics: 'number',
  totalTopics: 'number',
  lastVisitedTopicId: 'string | null',
  /** Epoch milliseconds. */
  enrolledAt: 'number',
})

const listMyRoadmapsContract = oc
  .input(type({}))
  .output(type({ enrollments: myEnrollmentSchema.array() }))

const appContract = {
  healthCheck: healthCheckContract,
  privateData: privateDataContract,
  userCount: userCountContract,
  listRoadmaps: listRoadmapsContract,
  getRoadmapTree: getRoadmapTreeContract,
  getRoadmapProgress: getRoadmapProgressContract,
  setTopicProgress: setTopicProgressContract,
  visitTopic: visitTopicContract,
  listMyRoadmaps: listMyRoadmapsContract,
}

type AppContract = typeof appContract
type AppContractClient = ContractRouterClient<typeof appContract>

export { appContract, type AppContract, type AppContractClient }
