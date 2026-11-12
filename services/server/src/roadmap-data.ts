import type { Database } from '@moko/db'
import { enrollment, topic, topicProgress } from '@moko/db/schema/roadmap'
import { and, eq, inArray, sql } from 'drizzle-orm'

import { groupByParentId } from './roadmap-rules'

/** A Topic row as stored; rule evaluation and the tree builders consume this. */
type TopicRow = typeof topic.$inferSelect

/** Loads every Topic of a Roadmap, ordered by sortOrder.
 * @param {Database} db - the database handle.
 * @param {string} roadmapId - the Roadmap id.
 * @returns {Promise<TopicRow[]>} the Topic rows.
 */
function loadRoadmapTopics(db: Database, roadmapId: string): Promise<TopicRow[]> {
  return db.select().from(topic).where(eq(topic.roadmapId, roadmapId)).orderBy(topic.sortOrder)
}

/** Loads the ids of the user's completed Topics among the given ids.
 * @param {Database} db - the database handle.
 * @param {string} userId - the caller's user id.
 * @param {string[]} topicIds - the Topic ids to check.
 * @returns {Promise<Set<string>>} ids of Topics the user has completed.
 */
async function loadCompletedTopicIds(
  db: Database,
  userId: string,
  topicIds: string[],
): Promise<Set<string>> {
  if (topicIds.length === 0) {
    return new Set()
  }
  const rows = await db
    .select({ topicId: topicProgress.topicId })
    .from(topicProgress)
    .where(
      and(
        eq(topicProgress.userId, userId),
        eq(topicProgress.status, 'completed'),
        inArray(topicProgress.topicId, topicIds),
      ),
    )
  return new Set(rows.map((row) => row.topicId))
}

/** Orders Topics by tree position (pre-order: parents before children,
 * siblings by sortOrder).
 * @param {TopicRow[]} topics - every Topic in the Roadmap, sortOrder-ordered.
 * @returns {TopicRow[]} the Topics in tree position.
 */
function orderByTreePosition(topics: TopicRow[]): TopicRow[] {
  const childrenOf = groupByParentId(topics)
  const ordered: TopicRow[] = []
  const visit = (nodes: TopicRow[]): void => {
    for (const node of nodes) {
      ordered.push(node)
      visit(childrenOf.get(node.id) ?? [])
    }
  }
  // oxlint-disable-next-line unicorn/no-null -- Map key: root Topics have no parent
  visit(childrenOf.get(null) ?? [])
  return ordered
}

/** Lazily creates the caller's Enrollment in a Roadmap (no-op when it exists).
 * @param {Database} db - the database handle.
 * @param {string} userId - the caller's user id.
 * @param {string} roadmapId - the Roadmap id.
 * @returns {Promise<void>}
 */
async function ensureEnrollment(db: Database, userId: string, roadmapId: string): Promise<void> {
  await db
    .insert(enrollment)
    .values({ id: crypto.randomUUID(), userId, roadmapId })
    .onConflictDoNothing()
}

/** Counts real Topics (sections excluded) per Roadmap.
 * @param {Database} db - the database handle.
 * @param {string[]} roadmapIds - the Roadmap ids to count.
 * @returns {Promise<Map<string, number>>} real-topic count per Roadmap id.
 */
async function countRealTopicsByRoadmap(
  db: Database,
  roadmapIds: string[],
): Promise<Map<string, number>> {
  const rows = await db
    .select({ roadmapId: topic.roadmapId, count: sql<number>`count(*)` })
    .from(topic)
    .where(and(eq(topic.type, 'topic'), inArray(topic.roadmapId, roadmapIds)))
    .groupBy(topic.roadmapId)
  return new Map(rows.map((row) => [row.roadmapId, row.count]))
}

/** Counts the caller's completed real Topics per Roadmap.
 * @param {Database} db - the database handle.
 * @param {string} userId - the caller's user id.
 * @param {string[]} roadmapIds - the Roadmap ids to count.
 * @returns {Promise<Map<string, number>>} completed-topic count per Roadmap id.
 */
async function countCompletedTopicsByRoadmap(
  db: Database,
  userId: string,
  roadmapIds: string[],
): Promise<Map<string, number>> {
  const rows = await db
    .select({ roadmapId: topic.roadmapId, count: sql<number>`count(*)` })
    .from(topicProgress)
    .innerJoin(topic, eq(topicProgress.topicId, topic.id))
    .where(
      and(
        eq(topicProgress.userId, userId),
        eq(topicProgress.status, 'completed'),
        eq(topic.type, 'topic'),
        inArray(topic.roadmapId, roadmapIds),
      ),
    )
    .groupBy(topic.roadmapId)
  return new Map(rows.map((row) => [row.roadmapId, row.count]))
}

export {
  countCompletedTopicsByRoadmap,
  countRealTopicsByRoadmap,
  ensureEnrollment,
  loadCompletedTopicIds,
  loadRoadmapTopics,
  orderByTreePosition,
  type TopicRow,
}
