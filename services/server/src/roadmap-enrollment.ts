import type { Database } from '@moko/db'
import { enrollment, roadmap, topic } from '@moko/db/schema/roadmap'
import { ORPCError } from '@orpc/server'
import { and, eq, inArray } from 'drizzle-orm'

import {
  countCompletedTopicsByRoadmap,
  countRealTopicsByRoadmap,
  ensureEnrollment,
} from './roadmap-data'

/** The caller's Enrollment summary within a Roadmap. */
interface EnrollmentSummary {
  completedTopics: number
  lastVisitedTopicId: string | null
}

/** A Roadmap summary as served by {@link listRoadmaps}. */
interface RoadmapSummary {
  id: string
  slug: string
  title: string
  description: string
  /** Count of real Topics (sections excluded) in the Roadmap. */
  topicCount: number
  /** The caller's Enrollment summary; null when anonymous or not enrolled. */
  enrollment: EnrollmentSummary | null
}

/** One of the caller's Enrollments, as served by {@link listMyRoadmaps}. */
interface MyRoadmapEnrollment {
  roadmap: {
    id: string
    slug: string
    title: string
    description: string
  }
  completedTopics: number
  totalTopics: number
  lastVisitedTopicId: string | null
  enrolledAt: number
}

/** A Roadmap row as stored. */
type RoadmapRow = typeof roadmap.$inferSelect

/** Loads the caller's Enrollment summary per Roadmap id.
 * @param {Database} db - the database handle.
 * @param {string} userId - the caller's user id.
 * @param {string[]} roadmapIds - the Roadmap ids to look up.
 * @returns {Promise<Map<string, EnrollmentSummary>>} the summary per enrolled Roadmap id.
 */
async function loadEnrollmentSummaries(
  db: Database,
  userId: string,
  roadmapIds: string[],
): Promise<Map<string, EnrollmentSummary>> {
  const enrollmentRows = await db
    .select()
    .from(enrollment)
    .where(and(eq(enrollment.userId, userId), inArray(enrollment.roadmapId, roadmapIds)))
  if (enrollmentRows.length === 0) {
    return new Map()
  }
  const completed = await countCompletedTopicsByRoadmap(
    db,
    userId,
    enrollmentRows.map((row) => row.roadmapId),
  )
  return new Map(
    enrollmentRows.map((row) => [
      row.roadmapId,
      {
        completedTopics: completed.get(row.roadmapId) ?? 0,
        lastVisitedTopicId: row.lastVisitedTopicId,
      },
    ]),
  )
}

/** Renders one Roadmap row as a summary with counts and Enrollment state.
 * @param {RoadmapRow} row - the Roadmap.
 * @param {Map<string, number>} totals - real-topic count per Roadmap id.
 * @param {Map<string, EnrollmentSummary>} enrollments - the caller's summaries per Roadmap id.
 * @returns {RoadmapSummary} the summary.
 */
function toRoadmapSummary(
  row: RoadmapRow,
  totals: Map<string, number>,
  enrollments: Map<string, EnrollmentSummary>,
): RoadmapSummary {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    topicCount: totals.get(row.id) ?? 0,
    // oxlint-disable-next-line unicorn/no-null -- contract: not-enrolled serializes as null
    enrollment: enrollments.get(row.id) ?? null,
  }
}

/** Lists every Roadmap with its real-Topic count and, for authenticated
 * callers, their Enrollment summary per Roadmap.
 * @param {Database} db - the database handle.
 * @param {string | null} userId - the caller's user id, or null when anonymous.
 * @returns {Promise<{ roadmaps: RoadmapSummary[] }>} all Roadmaps.
 */
async function listRoadmaps(
  db: Database,
  userId: string | null,
): Promise<{ roadmaps: RoadmapSummary[] }> {
  const roadmapRows = await db.select().from(roadmap).orderBy(roadmap.createdAt, roadmap.id)
  if (roadmapRows.length === 0) {
    return { roadmaps: [] }
  }
  const roadmapIds = roadmapRows.map((row) => row.id)
  const totals = await countRealTopicsByRoadmap(db, roadmapIds)
  const enrollments = userId
    ? await loadEnrollmentSummaries(db, userId, roadmapIds)
    : new Map<string, EnrollmentSummary>()
  return { roadmaps: roadmapRows.map((row) => toRoadmapSummary(row, totals, enrollments)) }
}

/** Records the caller's visit to a Topic, lazily creating the Enrollment
 * on first interaction; carries the resume state (last visited Topic).
 * @param {Database} db - the database handle.
 * @param {string} userId - the caller's user id.
 * @param {string} topicId - the visited Topic id.
 * @returns {Promise<{ roadmapId: string, lastVisitedTopicId: string }>} the Roadmap and visited Topic.
 * @throws {ORPCError} NOT_FOUND when no Topic has the id.
 */
async function visitTopic(
  db: Database,
  userId: string,
  topicId: string,
): Promise<{ roadmapId: string; lastVisitedTopicId: string }> {
  const [topicRow] = await db.select().from(topic).where(eq(topic.id, topicId)).limit(1)
  if (!topicRow) {
    throw new ORPCError('NOT_FOUND', { message: `No topic with id '${topicId}'` })
  }
  await ensureEnrollment(db, userId, topicRow.roadmapId)
  await db
    .update(enrollment)
    .set({ lastVisitedTopicId: topicId, updatedAt: new Date() })
    .where(and(eq(enrollment.userId, userId), eq(enrollment.roadmapId, topicRow.roadmapId)))
  return { roadmapId: topicRow.roadmapId, lastVisitedTopicId: topicId }
}

/** Renders one joined Enrollment/Roadmap row with Progress aggregates.
 * @param {object} row - the joined Enrollment and Roadmap row.
 * @param {Map<string, number>} totals - real-topic count per Roadmap id.
 * @param {Map<string, number>} completed - completed-topic count per Roadmap id.
 * @returns {MyRoadmapEnrollment} the Enrollment entry.
 */
function toMyRoadmapEnrollment(
  row: { enrollment: typeof enrollment.$inferSelect; roadmap: RoadmapRow },
  totals: Map<string, number>,
  completed: Map<string, number>,
): MyRoadmapEnrollment {
  return {
    roadmap: {
      id: row.roadmap.id,
      slug: row.roadmap.slug,
      title: row.roadmap.title,
      description: row.roadmap.description,
    },
    completedTopics: completed.get(row.roadmap.id) ?? 0,
    totalTopics: totals.get(row.roadmap.id) ?? 0,
    lastVisitedTopicId: row.enrollment.lastVisitedTopicId,
    enrolledAt: row.enrollment.createdAt.getTime(),
  }
}

/** Lists the caller's Enrollments with per-Roadmap Progress aggregates.
 * @param {Database} db - the database handle.
 * @param {string} userId - the caller's user id.
 * @returns {Promise<{ enrollments: MyRoadmapEnrollment[] }>} the Enrollments.
 */
async function listMyRoadmaps(
  db: Database,
  userId: string,
): Promise<{ enrollments: MyRoadmapEnrollment[] }> {
  const rows = await db
    .select({ enrollment, roadmap })
    .from(enrollment)
    .innerJoin(roadmap, eq(enrollment.roadmapId, roadmap.id))
    .where(eq(enrollment.userId, userId))
    .orderBy(enrollment.createdAt)
  if (rows.length === 0) {
    return { enrollments: [] }
  }

  const roadmapIds = rows.map((row) => row.roadmap.id)
  const [totals, completed] = await Promise.all([
    countRealTopicsByRoadmap(db, roadmapIds),
    countCompletedTopicsByRoadmap(db, userId, roadmapIds),
  ])
  return { enrollments: rows.map((row) => toMyRoadmapEnrollment(row, totals, completed)) }
}

export {
  listMyRoadmaps,
  listRoadmaps,
  visitTopic,
  type EnrollmentSummary,
  type MyRoadmapEnrollment,
  type RoadmapSummary,
}
