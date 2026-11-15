import type { Database } from '@moko/db'
import { resource, roadmap, topic } from '@moko/db/schema/roadmap'

/**
 * Fixture graph (an independent, hand-built source of truth — deliberately
 * NOT the seed data, so the tests can't drift with it):
 *
 * ```
 * sec-foundations (section)
 *   t-latency        rules: self / always            + 1 resource
 *   t-throughput     rules: self / previous_sibling
 * sec-scaling (section)
 *   t-sharding       rules: children_all
 *     t-shard-key    rules: self
 *     t-resharding   rules: self
 *   t-caching        rules: children_count(1)
 *     t-cache-invalidation
 *     t-cache-eviction
 * ```
 */

/** Inserts the Foundations section and its Topics.
 * @param {Database} db - the database handle.
 * @returns {Promise<void>}
 */
async function insertFoundationTopics(db: Database): Promise<void> {
  await db.insert(topic).values([
    {
      id: 'sec-foundations',
      roadmapId: 'rm-1',
      type: 'section',
      title: 'Foundations',
      sortOrder: 0,
      completionRule: 'children_all',
    },
    {
      id: 't-latency',
      roadmapId: 'rm-1',
      parentId: 'sec-foundations',
      type: 'topic',
      title: 'Latency',
      sortOrder: 0,
    },
    {
      id: 't-throughput',
      roadmapId: 'rm-1',
      parentId: 'sec-foundations',
      type: 'topic',
      title: 'Throughput',
      sortOrder: 1,
      unlockRule: 'previous_sibling',
    },
  ])
}

/** Inserts the Scaling section and its Sharding topic branch.
 * @param {Database} db - the database handle.
 * @returns {Promise<void>}
 */
async function insertShardingTopics(db: Database): Promise<void> {
  await db.insert(topic).values([
    {
      id: 'sec-scaling',
      roadmapId: 'rm-1',
      type: 'section',
      title: 'Scaling',
      sortOrder: 1,
      completionRule: 'children_all',
    },
    {
      id: 't-sharding',
      roadmapId: 'rm-1',
      parentId: 'sec-scaling',
      type: 'topic',
      title: 'Sharding',
      sortOrder: 0,
      completionRule: 'children_all',
    },
    {
      id: 't-shard-key',
      roadmapId: 'rm-1',
      parentId: 't-sharding',
      type: 'topic',
      title: 'Shard Keys',
      sortOrder: 0,
    },
    {
      id: 't-resharding',
      roadmapId: 'rm-1',
      parentId: 't-sharding',
      type: 'topic',
      title: 'Resharding',
      sortOrder: 1,
    },
  ])
}

/** Inserts the Scaling section's Caching topic branch.
 * @param {Database} db - the database handle.
 * @returns {Promise<void>}
 */
async function insertCachingTopics(db: Database): Promise<void> {
  await db.insert(topic).values([
    {
      id: 't-caching',
      roadmapId: 'rm-1',
      parentId: 'sec-scaling',
      type: 'topic',
      title: 'Caching Strategies',
      sortOrder: 1,
      completionRule: 'children_count',
      completionRuleCount: 1,
    },
    {
      id: 't-cache-invalidation',
      roadmapId: 'rm-1',
      parentId: 't-caching',
      type: 'topic',
      title: 'Cache Invalidation',
      sortOrder: 0,
    },
    {
      id: 't-cache-eviction',
      roadmapId: 'rm-1',
      parentId: 't-caching',
      type: 'topic',
      title: 'Eviction Policies',
      sortOrder: 1,
    },
  ])
}

/** Inserts the fixture Roadmap (see the graph above).
 * @param {Database} db - the database handle.
 * @returns {Promise<void>}
 */
async function insertFixtureRoadmap(db: Database): Promise<void> {
  await db.insert(roadmap).values({
    id: 'rm-1',
    slug: 'test-roadmap',
    title: 'Test Roadmap',
    description: 'A fixture roadmap for integration tests',
  })
  await insertFoundationTopics(db)
  await insertShardingTopics(db)
  await insertCachingTopics(db)
  await db.insert(resource).values([
    {
      id: 'res-1',
      topicId: 't-latency',
      title: 'Latency Numbers Every Programmer Should Know',
      url: 'https://example.com/latency-numbers',
      type: 'article',
      sortOrder: 0,
    },
  ])
}

export { insertFixtureRoadmap }
