import type { Database } from '@moko/db'
import { resource, roadmap } from '@moko/db/schema/roadmap'
import { ORPCError } from '@orpc/server'
import { eq, inArray } from 'drizzle-orm'

import type { TopicRow } from './roadmap-data'
import { loadRoadmapTopics } from './roadmap-data'

/** A Resource attached to a Topic, as served over the RPC boundary. */
interface ResourceNode {
  id: string
  title: string
  url: string
  type: 'article' | 'video' | 'docs' | 'course' | 'official'
  sortOrder: number
}

/** A Topic node in a Roadmap tree; children are nested, not flattened. */
interface TopicNode {
  id: string
  parentId: string | null
  type: 'section' | 'topic'
  title: string
  content: string | null
  sortOrder: number
  unlockRule: 'always' | 'previous_sibling'
  completionRule: 'self' | 'children_all' | 'children_count'
  completionRuleCount: number | null
  resources: ResourceNode[]
  children: TopicNode[]
}

/** Output of {@link getRoadmapTree}. */
interface RoadmapTree {
  roadmap: {
    id: string
    slug: string
    title: string
    description: string
  }
  topics: TopicNode[]
}

/** A Resource row as stored. */
type ResourceRow = typeof resource.$inferSelect

/** Groups sortOrder-ordered Resource rows by their Topic id.
 * @param {ResourceRow[]} resourceRows - the Resource rows.
 * @returns {Map<string, ResourceNode[]>} Resources per Topic id.
 */
function groupResourcesByTopic(resourceRows: ResourceRow[]): Map<string, ResourceNode[]> {
  const resourcesByTopic = new Map<string, ResourceNode[]>()
  for (const row of resourceRows) {
    const list = resourcesByTopic.get(row.topicId) ?? []
    list.push({
      id: row.id,
      title: row.title,
      url: row.url,
      type: row.type,
      sortOrder: row.sortOrder,
    })
    resourcesByTopic.set(row.topicId, list)
  }
  return resourcesByTopic
}

/** Converts a Topic row into a leaf {@link TopicNode} with its Resources.
 * @param {TopicRow} row - the Topic row.
 * @param {ResourceNode[]} resources - the Topic's Resources, sortOrder-ordered.
 * @returns {TopicNode} the detached node (children attached later).
 */
function toTopicNode(row: TopicRow, resources: ResourceNode[]): TopicNode {
  return {
    id: row.id,
    parentId: row.parentId,
    type: row.type,
    title: row.title,
    content: row.content,
    sortOrder: row.sortOrder,
    unlockRule: row.unlockRule,
    completionRule: row.completionRule,
    completionRuleCount: row.completionRuleCount,
    resources,
    children: [],
  }
}

/** Attaches each node to its parent (or the roots), preserving sortOrder.
 * @param {TopicRow[]} topicRows - every Topic in the Roadmap, sortOrder-ordered.
 * @param {Map<string, TopicNode>} nodes - every node, keyed by Topic id.
 * @returns {TopicNode[]} the root Topics with nested children.
 */
function attachTopics(topicRows: TopicRow[], nodes: Map<string, TopicNode>): TopicNode[] {
  const roots: TopicNode[] = []
  for (const row of topicRows) {
    const node = nodes.get(row.id) as TopicNode
    const parent = row.parentId === null ? undefined : nodes.get(row.parentId)
    if (parent) {
      parent.children.push(node)
    } else {
      roots.push(node)
    }
  }
  return roots
}

/** Nests sortOrder-ordered Topic rows into a tree, attaching Resources.
 * @param {TopicRow[]} topicRows - every Topic in the Roadmap, sortOrder-ordered.
 * @param {Map<string, ResourceNode[]>} resourcesByTopic - Resources per Topic id.
 * @returns {TopicNode[]} the root Topics with nested children.
 */
function buildTopicTree(
  topicRows: TopicRow[],
  resourcesByTopic: Map<string, ResourceNode[]>,
): TopicNode[] {
  const nodes = new Map<string, TopicNode>()
  for (const row of topicRows) {
    nodes.set(row.id, toTopicNode(row, resourcesByTopic.get(row.id) ?? []))
  }
  return attachTopics(topicRows, nodes)
}

/** Serves one Roadmap as a nested tree of Topics with Resources attached.
 * @param {Database} db - the database handle.
 * @param {string} slug - the Roadmap slug.
 * @returns {Promise<RoadmapTree>} the Roadmap meta plus its nested Topics.
 * @throws {ORPCError} NOT_FOUND when no Roadmap has the slug.
 */
async function getRoadmapTree(db: Database, slug: string): Promise<RoadmapTree> {
  const [roadmapRow] = await db.select().from(roadmap).where(eq(roadmap.slug, slug)).limit(1)
  if (!roadmapRow) {
    throw new ORPCError('NOT_FOUND', { message: `No roadmap with slug '${slug}'` })
  }

  const topicRows = await loadRoadmapTopics(db, roadmapRow.id)
  const topicIds = topicRows.map((row) => row.id)
  const resourceRows =
    topicIds.length > 0
      ? await db
          .select()
          .from(resource)
          .where(inArray(resource.topicId, topicIds))
          .orderBy(resource.sortOrder)
      : []

  return {
    roadmap: {
      id: roadmapRow.id,
      slug: roadmapRow.slug,
      title: roadmapRow.title,
      description: roadmapRow.description,
    },
    topics: buildTopicTree(topicRows, groupResourcesByTopic(resourceRows)),
  }
}

export { getRoadmapTree, type ResourceNode, type RoadmapTree, type TopicNode }
