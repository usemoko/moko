/* oxlint-disable import/no-nodejs-modules, max-lines -- single-file module by ownership constraint: Workers-safe seed loader core plus its Node-only CLI; every `node:` import is dynamic so importing the module stays safe in Workers bundles. */
import { and, eq, inArray, notInArray, sql } from 'drizzle-orm'
import { z } from 'zod'

import type { Database } from './database'
import { resource, roadmap, topic } from './schema'

const MAX_REPORTED_ISSUES = 5

const kebabKey = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u, 'must be a stable kebab-case key')

const resourceSeedSchema = z.object({
  title: z.string().min(1),
  url: z.url(),
  type: z.enum(['article', 'video', 'docs', 'course', 'official']),
})

const topicSeedSchema = z
  .object({
    key: kebabKey,
    type: z.enum(['section', 'topic']),
    title: z.string().min(1),
    parentKey: kebabKey.nullable(),
    sortOrder: z.number().int(),
    unlockRule: z.enum(['always', 'previous_sibling']),
    completionRule: z.enum(['self', 'children_all', 'children_count']),
    completionRuleCount: z.number().int().nullable(),
    content: z.string().nullable(),
    resources: z.array(resourceSeedSchema),
  })
  .superRefine((value, ctx) => {
    if (value.completionRule === 'children_count' && value.completionRuleCount === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['completionRuleCount'],
        message: 'is required when completionRule is "children_count"',
      })
    }
  })

const roadmapSeedSchema = z.object({
  slug: kebabKey,
  title: z.string().min(1),
  description: z.string().min(1),
  topics: z.array(topicSeedSchema),
})

type TopicSeed = z.infer<typeof topicSeedSchema>
type RoadmapSeed = z.infer<typeof roadmapSeedSchema>
type TopicRow = typeof topic.$inferInsert
type ResourceRow = typeof resource.$inferInsert
type Tx = Parameters<Parameters<Database['transaction']>[0]>[0]

/** Row counts touched by {@link seedRoadmaps}, totaled across all seed files. */
interface SeedSummary {
  roadmaps: number
  topics: number
  resources: number
}

// Deterministic IDs derived from content keys: re-seeding never duplicates
// rows and never invalidates progress rows that reference topics. Only seed
// content may change; the keys that identify it must stay stable.
const roadmapIdFor = (slug: string) => `roadmap:${slug}`
const topicIdFor = (slug: string, key: string) => `topic:${slug}:${key}`
const resourceIdFor = (slug: string, key: string, index: number) =>
  `resource:${slug}:${key}:${index}`

function parseJson(raw: string, seedPath: string): unknown {
  try {
    return JSON.parse(raw)
  } catch (error) {
    throw new Error(`Seed file ${seedPath} is not valid JSON`, { cause: error })
  }
}

// The file path appears in every error so a broken file is identifiable from the CLI output.
async function loadSeedFile(seedPath: string): Promise<RoadmapSeed> {
  const { readFile } = await import('node:fs/promises')
  const parsed = roadmapSeedSchema.safeParse(parseJson(await readFile(seedPath, 'utf8'), seedPath))
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, MAX_REPORTED_ISSUES)
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n')
    throw new Error(`Seed file ${seedPath} failed validation:\n${issues}`)
  }
  return parsed.data
}

// Depth-first placement, parents before children, so the self-referencing
// `parent_id` foreign key is satisfiable on insert.
function topologicalOrder(topics: TopicSeed[], byKey: Map<string, TopicSeed>): TopicSeed[] {
  const ordered: TopicSeed[] = []
  const placed = new Set<string>()
  const place = (entry: TopicSeed, seen: Set<string>): void => {
    if (placed.has(entry.key)) {
      return
    }
    if (seen.has(entry.key)) {
      throw new Error('Topic parent cycle detected')
    }
    seen.add(entry.key)
    const parent = entry.parentKey === null ? undefined : byKey.get(entry.parentKey)
    if (parent) {
      place(parent, seen)
    }
    placed.add(entry.key)
    ordered.push(entry)
  }
  for (const entry of topics) {
    place(entry, new Set())
  }
  return ordered
}

function orderTopics(topics: TopicSeed[], seedName: string): TopicSeed[] {
  const byKey = new Map<string, TopicSeed>()
  for (const entry of topics) {
    if (byKey.has(entry.key)) {
      throw new Error(`Duplicate topic key "${entry.key}" in ${seedName}`)
    }
    byKey.set(entry.key, entry)
  }
  for (const entry of topics) {
    if (entry.parentKey !== null && !byKey.has(entry.parentKey)) {
      throw new Error(
        `Unknown parentKey "${entry.parentKey}" (topic "${entry.key}") in ${seedName}`,
      )
    }
  }
  return topologicalOrder(topics, byKey)
}

function buildTopicRows(seed: RoadmapSeed, topics: TopicSeed[]): TopicRow[] {
  return topics.map((entry) => ({
    id: topicIdFor(seed.slug, entry.key),
    roadmapId: roadmapIdFor(seed.slug),
    // oxlint-disable-next-line unicorn/no-null -- SQL NULL: root topics have no parent
    parentId: entry.parentKey === null ? null : topicIdFor(seed.slug, entry.parentKey),
    type: entry.type,
    title: entry.title,
    content: entry.content,
    sortOrder: entry.sortOrder,
    unlockRule: entry.unlockRule,
    completionRule: entry.completionRule,
    completionRuleCount: entry.completionRuleCount,
  }))
}

function buildResourceRows(seed: RoadmapSeed, topics: TopicSeed[]): ResourceRow[] {
  return topics.flatMap((entry) =>
    entry.resources.map((r, index) => ({
      id: resourceIdFor(seed.slug, entry.key, index),
      topicId: topicIdFor(seed.slug, entry.key),
      title: r.title,
      url: r.url,
      type: r.type,
      sortOrder: index,
    })),
  )
}

async function upsertRoadmapRow(tx: Tx, seed: RoadmapSeed, now: Date): Promise<void> {
  await tx
    .insert(roadmap)
    .values({
      id: roadmapIdFor(seed.slug),
      slug: seed.slug,
      title: seed.title,
      description: seed.description,
    })
    .onConflictDoUpdate({
      target: roadmap.id,
      set: { slug: seed.slug, title: seed.title, description: seed.description, updatedAt: now },
    })
}

// Per-row values come from the excluded insert candidate on multi-row upsert.
async function upsertTopicRows(tx: Tx, rows: TopicRow[], now: Date): Promise<void> {
  if (rows.length === 0) {
    return
  }
  await tx
    .insert(topic)
    .values(rows)
    .onConflictDoUpdate({
      target: topic.id,
      set: {
        parentId: sql`excluded.parent_id`,
        type: sql`excluded.type`,
        title: sql`excluded.title`,
        content: sql`excluded.content`,
        sortOrder: sql`excluded.sort_order`,
        unlockRule: sql`excluded.unlock_rule`,
        completionRule: sql`excluded.completion_rule`,
        completionRuleCount: sql`excluded.completion_rule_count`,
        updatedAt: now,
      },
    })
}

// Progress never references resources, and their ids are positional, so
// delete-and-reinsert is the simplest correct refresh.
async function replaceResourceRows(tx: Tx, topicIds: string[], rows: ResourceRow[]): Promise<void> {
  if (topicIds.length > 0) {
    await tx.delete(resource).where(inArray(resource.topicId, topicIds))
  }
  if (rows.length > 0) {
    await tx.insert(resource).values(rows)
  }
}

// Convergence: topics removed from the seed file are deleted. Their Progress
// rows cascade (progress on a removed Topic is meaningless), and enrollments'
// lastVisitedTopicId settles to NULL via the FK's ON DELETE SET NULL.
async function deleteStaleTopicRows(tx: Tx, roadmapId: string, keepIds: string[]): Promise<void> {
  await tx
    .delete(topic)
    .where(
      and(
        eq(topic.roadmapId, roadmapId),
        keepIds.length > 0 ? notInArray(topic.id, keepIds) : undefined,
      ),
    )
}

async function upsertRoadmap(
  db: Database,
  seed: RoadmapSeed,
): Promise<{ topics: number; resources: number }> {
  const topics = orderTopics(seed.topics, seed.slug)
  const topicRows = buildTopicRows(seed, topics)
  const resourceRows = buildResourceRows(seed, topics)
  const now = new Date()
  const roadmapId = roadmapIdFor(seed.slug)
  const topicIds = topicRows.map((row) => row.id)
  await db.transaction(async (tx) => {
    await upsertRoadmapRow(tx, seed, now)
    await deleteStaleTopicRows(tx, roadmapId, topicIds)
    await upsertTopicRows(tx, topicRows, now)
    await replaceResourceRows(tx, topicIds, resourceRows)
  })
  return { topics: topicRows.length, resources: resourceRows.length }
}

/**
 * Loads roadmap seed files and upserts them idempotently: deterministic,
 * content-derived ids plus `ON CONFLICT DO UPDATE` mean re-seeding updates
 * titles, rules, and content in place instead of duplicating rows, and
 * topics removed from a seed file are deleted on the next run.
 *
 * @param {Database} db - the drizzle client (sqlite dialect).
 * @param {string[]} seedPaths - absolute paths to seed JSON files.
 * @returns {Promise<SeedSummary>} row counts totaled across all seed files.
 */
async function seedRoadmaps(db: Database, seedPaths: string[]): Promise<SeedSummary> {
  const summary: SeedSummary = { roadmaps: 0, topics: 0, resources: 0 }
  for (const seedPath of seedPaths) {
    // Sequential on purpose: deterministic logs, one SQLite writer at a time.
    // oxlint-disable-next-line no-await-in-loop
    const seed = await loadSeedFile(seedPath)
    // oxlint-disable-next-line no-await-in-loop
    const counts = await upsertRoadmap(db, seed)
    summary.roadmaps += 1
    summary.topics += counts.topics
    summary.resources += counts.resources
    console.log(
      `seeded "${seed.slug}": ${counts.topics} topics, ${counts.resources} resources (${seedPath})`,
    )
  }
  return summary
}

// Resolve everything relative to this file so the command works from any cwd.
async function resolveCliPaths() {
  const { dirname, join } = await import('node:path')
  const { fileURLToPath } = await import('node:url')
  const here = dirname(fileURLToPath(import.meta.url))
  return {
    seedsDir: join(here, '..', 'seeds'),
    migrationsFolder: join(here, 'migrations'),
    defaultDbPath: join(here, '..', '..', '..', 'local.db'),
  }
}

async function listSeedFiles(seedsDir: string): Promise<string[]> {
  const { readdir } = await import('node:fs/promises')
  const { join } = await import('node:path')
  const entries = await readdir(seedsDir, { withFileTypes: true })
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => join(seedsDir, entry.name))
    .toSorted((a, b) => a.localeCompare(b))
}

// Mirrors `createServices` in services/server: MOKO_LOCAL_DB_URL accepts both
// `file:` URLs and bare paths.
async function createLocalDb(defaultDbPath: string): Promise<Database> {
  const { createDb } = await import('./index')
  const dbUrl = process.env.MOKO_LOCAL_DB_URL ?? defaultDbPath
  return createDb({ sqlite: dbUrl.replace(/^file:/u, '') })
}

/**
 * CLI entry point (`pnpm --filter @moko/db db:seed`). Node-only: applies
 * pending migrations to the local SQLite database, then seeds every
 * `seeds/*.json` file. The database defaults to `local.db` at the repo root.
 *
 * @returns {Promise<void>} resolves once every seed file is loaded.
 */
async function runSeedCli(): Promise<void> {
  const paths = await resolveCliPaths()
  const db = await createLocalDb(paths.defaultDbPath)
  const { migrateLocalDb } = await import('./index')
  // A fresh checkout has no tables yet; migrating first makes seeding work
  // on any local database, same as the local server's boot path.
  await migrateLocalDb(db, { migrationsFolder: paths.migrationsFolder })
  const seedPaths = await listSeedFiles(paths.seedsDir)
  if (seedPaths.length === 0) {
    console.log(`no seed files found in ${paths.seedsDir}`)
    return
  }
  const summary = await seedRoadmaps(db, seedPaths)
  console.log(
    `seeded ${summary.roadmaps} roadmap(s), ${summary.topics} topic(s), ${summary.resources} resource(s) total`,
  )
}

// Main-module check: run the CLI only when this file is the process entry
// point. `process` and the `node:url` import are guarded/lazy so importing
// this module from Workers code never executes Node-only code paths.
async function isMainModule(): Promise<boolean> {
  if (typeof process === 'undefined' || typeof process.argv[1] !== 'string') {
    return false
  }
  const { pathToFileURL } = await import('node:url')
  return pathToFileURL(process.argv[1]).href === import.meta.url
}

if (await isMainModule()) {
  await runSeedCli()
}

export { seedRoadmaps, type RoadmapSeed, type SeedSummary }
