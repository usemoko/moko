import { expect } from 'vite-plus/test'

import { signInAndExchange } from '../flow'
import type { Harness } from '../harness'
import { callApp, installGitHubUser, rpcPayload } from '../harness'

/** One oRPC procedure call at the HTTP boundary. */
interface RpcCall {
  procedure: string
  input: unknown
  bearer?: string
}

/** Calls an oRPC procedure at the HTTP boundary.
 * @param {Harness} harness - the test harness.
 * @param {RpcCall} call - the procedure, input, and optional bearer token.
 * @returns {Promise<Response>} the HTTP response.
 */
function callRpc(harness: Harness, call: RpcCall): Promise<Response> {
  return callApp(harness.app, {
    method: 'POST',
    path: `/rpc/${call.procedure}`,
    body: { json: call.input },
    bearer: call.bearer,
  })
}

/** Calls a procedure expecting 200 and returns its payload.
 * @param {Harness} harness - the test harness.
 * @param {RpcCall} call - the procedure, input, and optional bearer token.
 * @returns {Promise<any>} the decoded payload.
 */
async function rpcOk(harness: Harness, call: RpcCall): Promise<any> {
  const response = await callRpc(harness, call)
  expect(response.status).toBe(200)
  return rpcPayload(response)
}

/** Asserts an error response's status and oRPC error code; returns the payload.
 * @param {Response} response - the HTTP response.
 * @param {number} status - the expected HTTP status.
 * @param {string} code - the expected oRPC error code.
 * @returns {Promise<any>} the decoded error payload.
 */
async function rpcError(response: Response, status: number, code: string): Promise<any> {
  expect(response.status).toBe(status)
  const payload = (await rpcPayload(response)) as any
  expect(payload.code).toBe(code)
  return payload
}

/** Sets Progress on a Topic, expecting success.
 * @param {Harness} harness - the test harness.
 * @param {string} bearer - the caller's bearer token.
 * @param {{ topicId: string, status: string }} write - the Progress write.
 * @returns {Promise<any>} the procedure payload.
 */
function setProgress(
  harness: Harness,
  bearer: string,
  write: { topicId: string; status: string },
): Promise<any> {
  return rpcOk(harness, { procedure: 'setTopicProgress', input: write, bearer })
}

/** Fetches the caller's Progress on the fixture Roadmap.
 * @param {Harness} harness - the test harness.
 * @param {string} bearer - the caller's bearer token.
 * @returns {Promise<any>} the Progress payload.
 */
function roadmapProgress(harness: Harness, bearer: string): Promise<any> {
  return rpcOk(harness, { procedure: 'getRoadmapProgress', input: { roadmapId: 'rm-1' }, bearer })
}

/** Fetches the caller's Enrollments.
 * @param {Harness} harness - the test harness.
 * @param {string} bearer - the caller's bearer token.
 * @returns {Promise<any>} the listMyRoadmaps payload.
 */
function myRoadmaps(harness: Harness, bearer: string): Promise<any> {
  return rpcOk(harness, { procedure: 'listMyRoadmaps', input: {}, bearer })
}

/** Finds one Topic's entry in a getRoadmapProgress payload.
 * @param {any} progress - the Progress payload.
 * @param {string} topicId - the Topic id.
 * @returns {any} the Topic's entry.
 */
function findTopic(progress: any, topicId: string): any {
  return progress.topics.find((t: any) => t.topicId === topicId)
}

/** Fetches the fixture Roadmap's summary from listRoadmaps.
 * @param {Harness} harness - the test harness.
 * @param {string} [bearer] - optional bearer token.
 * @returns {Promise<any>} the Roadmap summary.
 */
async function listRoadmapsSummary(harness: Harness, bearer?: string): Promise<any> {
  const payload = await rpcOk(harness, { procedure: 'listRoadmaps', input: {}, bearer })
  return payload.roadmaps.find((r: any) => r.id === 'rm-1')
}

let githubId = 100

/** Signs in a fresh GitHub user and returns their bearer token.
 * @param {Harness} harness - the test harness.
 * @returns {Promise<string>} the bearer session token.
 */
function signInFreshUser(harness: Harness): Promise<string> {
  githubId += 1
  const login = `roadmap-user-${githubId}`
  installGitHubUser({
    profile: { id: githubId, login, email: `${login}@example.com` },
    emails: [{ email: `${login}@example.com`, primary: true, verified: true }],
  })
  return signInAndExchange(harness.app)
}

/** Asserts the sec-foundations subtree of the fixture graph.
 * @param {any} node - the sec-foundations TopicNode.
 * @returns {void}
 */
function expectFoundations(node: any): void {
  expect(node.type).toBe('section')
  expect(node.children.map((t: any) => t.id)).toEqual(['t-latency', 't-throughput'])
  expect(node.children[0].resources).toEqual([
    expect.objectContaining({
      title: 'Latency Numbers Every Programmer Should Know',
      type: 'article',
    }),
  ])
  expect(node.children[1].unlockRule).toBe('previous_sibling')
}

/** Asserts the sec-scaling subtree of the fixture graph.
 * @param {any} node - the sec-scaling TopicNode.
 * @returns {void}
 */
function expectScaling(node: any): void {
  const [sharding, caching] = node.children
  expect(sharding.completionRule).toBe('children_all')
  expect(sharding.children.map((t: any) => t.id)).toEqual(['t-shard-key', 't-resharding'])
  expect(caching.completionRule).toBe('children_count')
  expect(caching.completionRuleCount).toBe(1)
}

/** Asserts the caller's single Enrollment carries the expected aggregates.
 * @param {any} mine - the listMyRoadmaps payload.
 * @param {{ completedTopics: number, totalTopics: number }} aggregates - the expected aggregates.
 * @returns {void}
 */
function expectFirstEnrollment(
  mine: any,
  aggregates: { completedTopics: number; totalTopics: number },
): void {
  expect(mine.enrollments).toHaveLength(1)
  expect(mine.enrollments[0].roadmap.id).toBe('rm-1')
  expect(mine.enrollments[0].completedTopics).toBe(aggregates.completedTopics)
  expect(mine.enrollments[0].totalTopics).toBe(aggregates.totalTopics)
}

/** Asserts marking a Topic completed is rejected with completion_rule_unmet.
 * @param {Harness} harness - the test harness.
 * @param {string} bearer - the caller's bearer token.
 * @param {string} topicId - the Topic to complete.
 * @returns {Promise<void>}
 */
async function expectCompletionRejected(
  harness: Harness,
  bearer: string,
  topicId: string,
): Promise<void> {
  const response = await callRpc(harness, {
    procedure: 'setTopicProgress',
    input: { topicId, status: 'completed' },
    bearer,
  })
  const payload = await rpcError(response, 409, 'CONFLICT')
  expect(payload.data.reason).toBe('completion_rule_unmet')
}

/** Asserts the per-topic statuses and Locked flags after the known writes.
 * @param {any} progress - the Progress payload.
 * @returns {void}
 */
function expectKnownStatuses(progress: any): void {
  const latency = findTopic(progress, 't-latency')
  expect(latency.status).toBe('completed')
  expect(latency.completedAt).toEqual(expect.any(Number))
  const throughput = findTopic(progress, 't-throughput')
  expect(throughput.status).toBeNull()
  expect(throughput.locked).toBe(false)
  const shardKey = findTopic(progress, 't-shard-key')
  expect(shardKey.status).toBe('in_progress')
  expect(shardKey.completedAt).toBeNull()
  expect(findTopic(progress, 't-resharding').status).toBeNull()
}

/** Asserts the Enrollment entry after visiting t-latency.
 * @param {any} enrollment - the Enrollment entry.
 * @returns {void}
 */
function expectMyEnrollment(enrollment: any): void {
  expect(enrollment.roadmap).toEqual({
    id: 'rm-1',
    slug: 'test-roadmap',
    title: 'Test Roadmap',
    description: 'A fixture roadmap for integration tests',
  })
  expect(enrollment.completedTopics).toBe(0)
  expect(enrollment.totalTopics).toBe(8)
  expect(enrollment.lastVisitedTopicId).toBe('t-latency')
  expect(enrollment.enrolledAt).toEqual(expect.any(Number))
}

export {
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
}
