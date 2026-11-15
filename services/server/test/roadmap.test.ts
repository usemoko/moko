/* oxlint-disable import/no-nodejs-modules -- test cleanup runs on local Node */
import { rm } from 'node:fs/promises'

import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'

import type { Harness } from './harness'
import { restoreFetch, setupHarness } from './harness'
import { insertFixtureRoadmap } from './roadmap/fixture'
import {
  callRpc,
  expectCompletionRejected,
  expectFirstEnrollment,
  expectFoundations,
  expectKnownStatuses,
  expectMyEnrollment,
  expectScaling,
  findTopic,
  listRoadmapsSummary,
  myRoadmaps,
  roadmapProgress,
  rpcError,
  rpcOk,
  setProgress,
  signInFreshUser,
} from './roadmap/helpers'

async function expectRoadmapTree(harness: Harness): Promise<void> {
  const payload = await rpcOk(harness, {
    procedure: 'getRoadmapTree',
    input: { slug: 'test-roadmap' },
  })
  expect(payload.roadmap).toMatchObject({ id: 'rm-1', slug: 'test-roadmap', title: 'Test Roadmap' })
  expect(payload.topics.map((t: any) => t.id)).toEqual(['sec-foundations', 'sec-scaling'])
  expectFoundations(payload.topics[0])
  expectScaling(payload.topics[1])
}

async function expectUnknownSlug404(harness: Harness): Promise<void> {
  const response = await callRpc(harness, {
    procedure: 'getRoadmapTree',
    input: { slug: 'no-such-roadmap' },
  })
  await rpcError(response, 404, 'NOT_FOUND')
}

async function expectSetProgressHappyPath(harness: Harness): Promise<void> {
  const bearer = await signInFreshUser(harness)
  const inProgress = await setProgress(harness, bearer, {
    topicId: 't-latency',
    status: 'in_progress',
  })
  expect(inProgress).toMatchObject({ topicId: 't-latency', status: 'in_progress' })
  expect(inProgress.completedAt).toBeNull()
  const completed = await setProgress(harness, bearer, {
    topicId: 't-latency',
    status: 'completed',
  })
  expect(completed).toMatchObject({ topicId: 't-latency', status: 'completed' })
  expect(completed.completedAt).toEqual(expect.any(Number))
  const mine = await myRoadmaps(harness, bearer)
  expectFirstEnrollment(mine, { completedTopics: 1, totalTopics: 8 })
}

async function expectUnknownTopic404(harness: Harness): Promise<void> {
  const bearer = await signInFreshUser(harness)
  const response = await callRpc(harness, {
    procedure: 'setTopicProgress',
    input: { topicId: 'no-such-topic', status: 'in_progress' },
    bearer,
  })
  await rpcError(response, 404, 'NOT_FOUND')
}

async function expectLockedRejection(harness: Harness): Promise<void> {
  const bearer = await signInFreshUser(harness)
  const locked = await callRpc(harness, {
    procedure: 'setTopicProgress',
    input: { topicId: 't-throughput', status: 'in_progress' },
    bearer,
  })
  const payload = await rpcError(locked, 409, 'CONFLICT')
  expect(payload.data.reason).toBe('topic_locked')
  await setProgress(harness, bearer, { topicId: 't-latency', status: 'completed' })
  const allowed = await setProgress(harness, bearer, {
    topicId: 't-throughput',
    status: 'in_progress',
  })
  expect(allowed.status).toBe('in_progress')
}

async function expectLockedRejectsUnmark(harness: Harness): Promise<void> {
  const bearer = await signInFreshUser(harness)
  const locked = await callRpc(harness, {
    procedure: 'setTopicProgress',
    input: { topicId: 't-throughput', status: 'not_started' },
    bearer,
  })
  const payload = await rpcError(locked, 409, 'CONFLICT')
  expect(payload.data.reason).toBe('topic_locked')
}

async function expectCompletionRules(harness: Harness): Promise<void> {
  const bearer = await signInFreshUser(harness)
  await expectCompletionRejected(harness, bearer, 't-sharding')
  await setProgress(harness, bearer, { topicId: 't-shard-key', status: 'completed' })
  await expectCompletionRejected(harness, bearer, 't-sharding')
  await setProgress(harness, bearer, { topicId: 't-resharding', status: 'completed' })
  await setProgress(harness, bearer, { topicId: 't-sharding', status: 'completed' })
  await setProgress(harness, bearer, { topicId: 't-cache-invalidation', status: 'completed' })
  await setProgress(harness, bearer, { topicId: 't-caching', status: 'completed' })
}

async function expectSectionRejected(harness: Harness): Promise<void> {
  const bearer = await signInFreshUser(harness)
  const response = await callRpc(harness, {
    procedure: 'setTopicProgress',
    input: { topicId: 'sec-foundations', status: 'in_progress' },
    bearer,
  })
  const payload = await rpcError(response, 409, 'CONFLICT')
  expect(payload.data.reason).toBe('section_not_trackable')
}

async function expectUnmarkDeletesProgress(harness: Harness): Promise<void> {
  const bearer = await signInFreshUser(harness)
  await setProgress(harness, bearer, { topicId: 't-latency', status: 'completed' })
  const unmarked = await setProgress(harness, bearer, {
    topicId: 't-latency',
    status: 'not_started',
  })
  expect(unmarked.status).toBeNull()
  expect(unmarked.completedAt).toBeNull()
  const progress = await roadmapProgress(harness, bearer)
  const latency = findTopic(progress, 't-latency')
  expect(latency.status).toBeNull()
  expect(latency.completedAt).toBeNull()
  expect(progress.completedTopics).toBe(0)
}

async function expectUnmarkNeverStarted(harness: Harness): Promise<void> {
  const bearer = await signInFreshUser(harness)
  const unmarked = await setProgress(harness, bearer, {
    topicId: 't-latency',
    status: 'not_started',
  })
  expect(unmarked.status).toBeNull()
  const mine = await myRoadmaps(harness, bearer)
  expect(mine.enrollments).toHaveLength(1)
}

async function expectProgressRequiresAuth(harness: Harness): Promise<void> {
  const response = await callRpc(harness, {
    procedure: 'getRoadmapProgress',
    input: { roadmapId: 'rm-1' },
  })
  await rpcError(response, 401, 'UNAUTHORIZED')
}

async function expectProgressReport(harness: Harness): Promise<void> {
  const bearer = await signInFreshUser(harness)
  await setProgress(harness, bearer, { topicId: 't-latency', status: 'completed' })
  await setProgress(harness, bearer, { topicId: 't-shard-key', status: 'in_progress' })
  const progress = await roadmapProgress(harness, bearer)
  expect(progress.topics.map((t: any) => t.topicId)).toEqual([
    't-latency',
    't-throughput',
    't-sharding',
    't-shard-key',
    't-resharding',
    't-caching',
    't-cache-invalidation',
    't-cache-eviction',
  ])
  expectKnownStatuses(progress)
  expect(progress.completedTopics).toBe(1)
  expect(progress.totalTopics).toBe(8)
  expect(progress.lastVisitedTopicId).toBeNull()
}

async function expectLockedFlag(harness: Harness): Promise<void> {
  const bearer = await signInFreshUser(harness)
  const progress = await roadmapProgress(harness, bearer)
  const throughput = findTopic(progress, 't-throughput')
  expect(throughput.locked).toBe(true)
  expect(throughput.lockReason).toBe('previous_sibling_incomplete')
}

async function expectVisitTopic(harness: Harness): Promise<void> {
  const bearer = await signInFreshUser(harness)
  const visit = await rpcOk(harness, {
    procedure: 'visitTopic',
    input: { topicId: 't-latency' },
    bearer,
  })
  expect(visit).toEqual({ roadmapId: 'rm-1', lastVisitedTopicId: 't-latency' })
  const mine = await myRoadmaps(harness, bearer)
  expectMyEnrollment(mine.enrollments[0])
  const summary = await listRoadmapsSummary(harness, bearer)
  expect(summary.topicCount).toBe(8)
  expect(summary.enrollment).toEqual({ completedTopics: 0, lastVisitedTopicId: 't-latency' })
}

async function expectAnonymousListRoadmaps(harness: Harness): Promise<void> {
  const summary = await listRoadmapsSummary(harness)
  expect(summary.topicCount).toBe(8)
  expect(summary.enrollment).toBeNull()
}

/** The spec cases, registered below in declaration order.
 * @type {[string, (harness: Harness) => Promise<void>][]}
 */
const testCases: [string, (harness: Harness) => Promise<void>][] = [
  ['returns the roadmap tree with nested topics and resources, ordered', expectRoadmapTree],
  ['returns 404 NOT_FOUND for an unknown roadmap slug', expectUnknownSlug404],
  [
    'sets progress in_progress then completed, lazily creating the enrollment',
    expectSetProgressHappyPath,
  ],
  ['returns 404 NOT_FOUND for an unknown topic id', expectUnknownTopic404],
  [
    'rejects progress on a locked topic until the previous sibling is completed',
    expectLockedRejection,
  ],
  [
    "rejects even 'not_started' on a locked topic (locked blocks all progress writes)",
    expectLockedRejectsUnmark,
  ],
  [
    'enforces completion rules: children_all needs all children, children_count the configured count',
    expectCompletionRules,
  ],
  ['rejects progress on a section: sections carry no progress', expectSectionRejected],
  ["un-marks a topic: 'not_started' deletes the progress row", expectUnmarkDeletesProgress],
  [
    "treats 'not_started' on a never-started topic as a no-op and still enrolls",
    expectUnmarkNeverStarted,
  ],
  ['requires auth on getRoadmapProgress', expectProgressRequiresAuth],
  [
    'reports per-topic status and Locked flags in tree position, with aggregates',
    expectProgressReport,
  ],
  [
    'marks a topic Locked with lockReason while its previous sibling is incomplete',
    expectLockedFlag,
  ],
  [
    'visitTopic sets lastVisitedTopicId (lazily enrolling); listMyRoadmaps and listRoadmaps reflect it',
    expectVisitTopic,
  ],
  ['listRoadmaps serves anonymous callers a null enrollment', expectAnonymousListRoadmaps],
]

describe('roadmap rpc', () => {
  const harness = {} as Harness

  beforeAll(async () => {
    await setupHarness(harness)
    await insertFixtureRoadmap(harness.services.db)
  })

  afterAll(async () => {
    restoreFetch()
    await rm(harness.dir, { recursive: true, force: true })
  })

  for (const [name, run] of testCases) {
    it(name, () => run(harness))
  }
})
