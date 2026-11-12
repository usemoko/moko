import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core'
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

import { user } from './auth'
import { onUpdateNow, timestampNow } from './timestamp'

/**
 * A curated, system-authored learning graph on one subject (see
 * GLOSSARY.md). Users consume roadmaps; they never author them.
 */
const roadmap = sqliteTable('roadmap', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  createdAt: timestampNow('created_at'),
  updatedAt: timestampNow('updated_at').$onUpdate(onUpdateNow).notNull(),
})

/**
 * A single node in a roadmap's tree. A sub-topic is just a topic with a
 * parent; `type: 'section'` nodes are structural groupings that carry no
 * progress. The unlock and completion rule columns implement the per-topic
 * Unlock/Completion rules (see GLOSSARY.md and
 * docs/adr/0001-unlock-and-completion-rules-as-topic-columns.md).
 */
const topic = sqliteTable(
  'topic',
  {
    id: text('id').primaryKey(),
    roadmapId: text('roadmap_id')
      .notNull()
      .references(() => roadmap.id, { onDelete: 'cascade' }),
    parentId: text('parent_id').references((): AnySQLiteColumn => topic.id, {
      onDelete: 'cascade',
    }),
    type: text('type', { enum: ['section', 'topic'] }).notNull(),
    title: text('title').notNull(),
    /** Markdown body; null until content is written for the topic. */
    content: text('content'),
    sortOrder: integer('sort_order').notNull(),
    unlockRule: text('unlock_rule', { enum: ['always', 'previous_sibling'] })
      .notNull()
      .default('always'),
    completionRule: text('completion_rule', { enum: ['self', 'children_all', 'children_count'] })
      .notNull()
      .default('self'),
    /** Required children count when completionRule is 'children_count'. */
    completionRuleCount: integer('completion_rule_count'),
    createdAt: timestampNow('created_at'),
    updatedAt: timestampNow('updated_at').$onUpdate(onUpdateNow).notNull(),
  },
  (table) => [
    index('topic_roadmapId_idx').on(table.roadmapId),
    index('topic_parentId_idx').on(table.parentId),
  ],
)

/** A reference link (article, video, docs, …) attached to a topic. */
const resource = sqliteTable(
  'resource',
  {
    id: text('id').primaryKey(),
    topicId: text('topic_id')
      .notNull()
      .references(() => topic.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    url: text('url').notNull(),
    type: text('type', { enum: ['article', 'video', 'docs', 'course', 'official'] }).notNull(),
    sortOrder: integer('sort_order').notNull(),
    createdAt: timestampNow('created_at'),
    updatedAt: timestampNow('updated_at').$onUpdate(onUpdateNow).notNull(),
  },
  (table) => [index('resource_topicId_idx').on(table.topicId)],
)

/**
 * A user's relationship to a roadmap they have started; carries resume state
 * (the last visited topic). Created lazily on first interaction.
 */
const enrollment = sqliteTable(
  'enrollment',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    roadmapId: text('roadmap_id')
      .notNull()
      .references(() => roadmap.id, { onDelete: 'cascade' }),
    lastVisitedTopicId: text('last_visited_topic_id').references(() => topic.id, {
      onDelete: 'set null',
    }),
    createdAt: timestampNow('created_at'),
    updatedAt: timestampNow('updated_at').$onUpdate(onUpdateNow).notNull(),
  },
  (table) => [uniqueIndex('enrollment_userId_roadmapId_idx').on(table.userId, table.roadmapId)],
)

/** A user's status on one topic. Rows reference real topics only, never sections. */
const topicProgress = sqliteTable(
  'topic_progress',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    topicId: text('topic_id')
      .notNull()
      .references(() => topic.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['in_progress', 'completed'] }).notNull(),
    completedAt: integer('completed_at', { mode: 'timestamp_ms' }),
    createdAt: timestampNow('created_at'),
    updatedAt: timestampNow('updated_at').$onUpdate(onUpdateNow).notNull(),
  },
  (table) => [
    uniqueIndex('topic_progress_userId_topicId_idx').on(table.userId, table.topicId),
    index('topic_progress_topicId_idx').on(table.topicId),
  ],
)

export { enrollment, resource, roadmap, topic, topicProgress }
