import type { Database } from '@moko/db'
import { enrollment, topic, topicProgress } from '@moko/db/schema/roadmap'
import { ORPCError } from '@orpc/server'
import { and, eq, inArray } from 'drizzle-orm'

import type { TopicRow } from './roadmap-data'
import {
  ensureEnrollment,
  loadCompletedTopicIds,
  loadRoadmapTopics,
  orderByTreePosition,
} from './roadmap-data'
import type { LockReason, RuleContext } from './roadmap-rules'
import { createRuleContext, evaluateUnlock, isCompletionAllowed } from './roadmap-rules'

/** One real Topic's Progress entry within a Roadmap. */
interface RoadmapTopicProgress {
  topicId: string
  status: 'in_progress' | 'completed' | null
  completedAt: number | null
  locked: boolean
  lockReason: LockReason
}

/** Output of {@link getRoadmapProgress}. */
interface RoadmapProgress {
  topics: RoadmapTopicProgress[]
  completedTopics: number
  totalTopics: number
  lastVisitedTopicId: string | null
}

/** Output of {@link setTopicProgress}. */
interface SetTopicProgressResult {
  topicId: string
  status: 'in_progress' | 'completed' | null
  completedAt: number | null
}

/** Everything the rules need to judge a Progress write. */
interface ProgressWriteContext {
  topic: TopicRow
  rules: RuleContext
}

/** A Progress row as stored. */
type ProgressRow = typeof topicProgress.$inferSelect

/** Serves the caller's Progress on every real Topic of a Roadmap, with
 * server-computed Locked flags and aggregates.
 * @param {Database} db - the database handle.
 * @param {string} userId - the caller's user id.
 * @param {string} roadmapId - the Roadmap id.
 * @returns {Promise<RoadmapProgress>} per-topic Progress plus aggregates.
 */
async function getRoadmapProgress(
  db: Database,
  userId: string,
  roadmapId: string,
): Promise<RoadmapProgress> {
  const roadmapTopics = await loadRoadmapTopics(db, roadmapId)
  const realTopics = orderByTreePosition(roadmapTopics).filter((row) => row.type === 'topic')
  const realIds = realTopics.map((row) => row.id)
  const progressRows =
    realIds.length > 0
      ? await db
          .select()
          .from(topicProgress)
          .where(and(eq(topicProgress.userId, userId), inArray(topicProgress.topicId, realIds)))
      : []
  const progressById = new Map(progressRows.map((row) => [row.topicId, row]))
  const completedIds = new Set(
    progressRows.filter((row) => row.status === 'completed').map((row) => row.topicId),
  )
  const [enrollmentRow] = await db
    .select()
    .from(enrollment)
    .where(and(eq(enrollment.userId, userId), eq(enrollment.roadmapId, roadmapId)))
    .limit(1)
  const rules = createRuleContext(roadmapTopics, completedIds)

  return {
    topics: realTopics.map((row) =>
      toTopicProgress({ row, rules, progress: progressById.get(row.id) }),
    ),
    completedTopics: completedIds.size,
    totalTopics: realTopics.length,
    // oxlint-disable-next-line unicorn/no-null -- contract: no enrollment serializes as null
    lastVisitedTopicId: enrollmentRow?.lastVisitedTopicId ?? null,
  }
}

/** The inputs for building one real Topic's Progress entry. */
interface TopicProgressInput {
  row: TopicRow
  rules: RuleContext
  progress: ProgressRow | undefined
}

/** Builds one real Topic's Progress entry, computing its Locked state.
 * @param {TopicProgressInput} input - the Topic, the rule context, and the user's Progress row.
 * @returns {RoadmapTopicProgress} the entry.
 */
function toTopicProgress(input: TopicProgressInput): RoadmapTopicProgress {
  const unlock = evaluateUnlock(input.row, input.rules)
  const { row, progress } = input
  return {
    topicId: row.id,
    // oxlint-disable-next-line unicorn/no-null -- contract: absent progress serializes as null
    status: progress?.status ?? null,
    // oxlint-disable-next-line unicorn/no-null -- contract: absent completedAt serializes as null
    completedAt: progress?.completedAt?.getTime() ?? null,
    locked: unlock.locked,
    lockReason: unlock.lockReason,
  }
}

/** Loads the Topic and rule inputs for a Progress write.
 * @param {Database} db - the database handle.
 * @param {string} userId - the caller's user id.
 * @param {string} topicId - the Topic id.
 * @returns {Promise<ProgressWriteContext>} the rule inputs.
 * @throws {ORPCError} NOT_FOUND when no Topic has the id.
 * @throws {ORPCError} CONFLICT with reason 'section_not_trackable' for sections.
 */
async function loadProgressWriteContext(
  db: Database,
  userId: string,
  topicId: string,
): Promise<ProgressWriteContext> {
  const [topicRow] = await db.select().from(topic).where(eq(topic.id, topicId)).limit(1)
  if (!topicRow) {
    throw new ORPCError('NOT_FOUND', { message: `No topic with id '${topicId}'` })
  }
  if (topicRow.type === 'section') {
    throw new ORPCError('CONFLICT', {
      message: `Topic '${topicRow.id}' is a section; sections carry no progress`,
      data: { reason: 'section_not_trackable' },
    })
  }
  const roadmapTopics = await loadRoadmapTopics(db, topicRow.roadmapId)
  const completedIds = await loadCompletedTopicIds(
    db,
    userId,
    roadmapTopics.filter((row) => row.type === 'topic').map((row) => row.id),
  )
  return { topic: topicRow, rules: createRuleContext(roadmapTopics, completedIds) }
}

/** Applies the Unlock and Completion rules to a Progress write.
 * @param {ProgressWriteContext} context - the loaded rule inputs.
 * @param {'in_progress' | 'completed' | 'not_started'} status - the write's status.
 * @returns {void}
 * @throws {ORPCError} CONFLICT with reason 'topic_locked' when the Unlock rule is unmet.
 * @throws {ORPCError} CONFLICT with reason 'completion_rule_unmet' when marking completed violates the Completion rule.
 */
function assertProgressWriteAllowed(
  context: ProgressWriteContext,
  status: 'in_progress' | 'completed' | 'not_started',
): void {
  const unlock = evaluateUnlock(context.topic, context.rules)
  if (unlock.locked) {
    throw new ORPCError('CONFLICT', {
      message: `Topic '${context.topic.id}' is locked: ${unlock.lockReason ?? 'unknown'}`,
      data: { reason: 'topic_locked' },
    })
  }
  if (status === 'completed' && !isCompletionAllowed(context.topic, context.rules)) {
    throw new ORPCError('CONFLICT', {
      message: `Topic '${context.topic.id}' does not meet its completion rule yet`,
      data: { reason: 'completion_rule_unmet' },
    })
  }
}

/** Upserts the caller's Progress on one Topic; 'not_started' un-marks it.
 * @param {Database} db - the database handle.
 * @param {string} userId - the caller's user id.
 * @param {{ topicId: string, status: 'in_progress' | 'completed' | 'not_started' }} input - the write.
 * @returns {Promise<SetTopicProgressResult>} the Topic's Progress after the write.
 * @throws {ORPCError} NOT_FOUND when no Topic has the id.
 * @throws {ORPCError} CONFLICT with reason 'section_not_trackable' for sections.
 * @throws {ORPCError} CONFLICT with reason 'topic_locked' when the Unlock rule is unmet.
 * @throws {ORPCError} CONFLICT with reason 'completion_rule_unmet' when marking completed violates the Completion rule.
 */
async function setTopicProgress(
  db: Database,
  userId: string,
  input: { topicId: string; status: 'in_progress' | 'completed' | 'not_started' },
): Promise<SetTopicProgressResult> {
  const context = await loadProgressWriteContext(db, userId, input.topicId)
  assertProgressWriteAllowed(context, input.status)

  await ensureEnrollment(db, userId, context.topic.roadmapId)
  if (input.status === 'not_started') {
    return clearTopicProgress(db, userId, input.topicId)
  }
  // oxlint-disable-next-line unicorn/no-null -- DB NULL: in_progress has no completedAt
  const completedAt = input.status === 'completed' ? new Date() : null
  await db
    .insert(topicProgress)
    .values({
      id: crypto.randomUUID(),
      userId,
      topicId: input.topicId,
      status: input.status,
      completedAt,
    })
    .onConflictDoUpdate({
      target: [topicProgress.userId, topicProgress.topicId],
      set: { status: input.status, completedAt, updatedAt: new Date() },
    })
  return {
    topicId: input.topicId,
    status: input.status,
    // oxlint-disable-next-line unicorn/no-null -- contract: absent completedAt serializes as null
    completedAt: completedAt?.getTime() ?? null,
  }
}

/** Deletes the caller's Progress row on one Topic (un-mark).
 * @param {Database} db - the database handle.
 * @param {string} userId - the caller's user id.
 * @param {string} topicId - the Topic id.
 * @returns {Promise<SetTopicProgressResult>} the cleared Progress (all null).
 */
async function clearTopicProgress(
  db: Database,
  userId: string,
  topicId: string,
): Promise<SetTopicProgressResult> {
  await db
    .delete(topicProgress)
    .where(and(eq(topicProgress.userId, userId), eq(topicProgress.topicId, topicId)))
  // oxlint-disable-next-line unicorn/no-null -- contract: un-marked progress serializes as null
  return { topicId, status: null, completedAt: null }
}

export {
  getRoadmapProgress,
  setTopicProgress,
  type RoadmapProgress,
  type RoadmapTopicProgress,
  type SetTopicProgressResult,
}
