/* oxlint-disable import/no-nodejs-modules -- learning store is Node/SQLite only */
import type { DatabaseSync } from 'node:sqlite'
/* oxlint-enable import/no-nodejs-modules */

interface StoredSourcePassage {
  id: string
  sourceId: string
  sourceName: string
  text: string
  page?: number
}

interface GroundingStore {
  isConfirmed: (projectId: string, provider: string, account: string) => boolean
  confirm: (projectId: string, provider: string, account: string) => boolean
}

function migrateGrounding(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE grounding_confirmations (
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      account TEXT NOT NULL,
      confirmed_at INTEGER NOT NULL,
      PRIMARY KEY (project_id, provider, account)
    );
    CREATE INDEX idx_grounding_confirmations_project
      ON grounding_confirmations(project_id, confirmed_at);
  `)
}

const DEFAULT_GROUNDING_BUDGET = 6000
const WORD_TOKEN = /[A-Za-z0-9]+/gu

const STOPWORDS: Record<string, true> = {
  a: true,
  an: true,
  and: true,
  are: true,
  as: true,
  at: true,
  be: true,
  by: true,
  can: true,
  do: true,
  does: true,
  for: true,
  from: true,
  how: true,
  i: true,
  if: true,
  in: true,
  is: true,
  it: true,
  me: true,
  my: true,
  of: true,
  on: true,
  or: true,
  please: true,
  the: true,
  this: true,
  to: true,
  what: true,
  when: true,
  where: true,
  which: true,
  who: true,
  why: true,
  with: true,
  you: true,
  your: true,
}

function tokenize(text: string): string[] {
  const matches = text.match(WORD_TOKEN)
  if (matches === null) {
    return []
  }
  return matches.map((token) => token.toLowerCase())
}

function informativeTokens(query: string): string[] {
  return tokenize(query).filter((token) => token.length >= 2 && STOPWORDS[token] !== true)
}

interface ScoredPassage {
  passage: StoredSourcePassage
  index: number
  score: number
}

function queryTokenPattern(queryTokens: Iterable<string>): RegExp {
  return new RegExp(`(?<![A-Za-z0-9])(?:${[...queryTokens].join('|')})(?![A-Za-z0-9])`, 'gi')
}

function scoreOne(passage: StoredSourcePassage, index: number, pattern: RegExp): ScoredPassage {
  let score = 0
  pattern.lastIndex = 0
  while (pattern.exec(passage.text) !== null) {
    score += 1
  }
  return { passage, index, score }
}

function excerptWindow(text: string, queryTokens: readonly string[], maxLength: number): string {
  if (text.length <= maxLength) {
    return text
  }
  const hits: number[] = []
  const pattern = new RegExp(`(?<![a-z0-9])(?:${queryTokens.join('|')})(?![a-z0-9])`, 'giu')
  for (const match of text.matchAll(pattern)) {
    hits.push(match.index)
  }
  if (hits.length === 0) {
    return text.slice(0, maxLength)
  }
  let bestStart = 0
  let bestEnd = 0
  for (let i = 0, j = 0; i < hits.length; i += 1) {
    while (j < hits.length && hits[j]! - hits[i]! < maxLength) {
      j += 1
    }
    if (j - i > bestEnd - bestStart) {
      bestStart = i
      bestEnd = j
    }
  }
  const first = hits[bestStart]!
  const last = hits[bestEnd - 1]!
  const start = Math.min(
    Math.max(0, Math.floor((first + last - maxLength) / 2)),
    text.length - maxLength,
  )
  return text.slice(start, start + maxLength)
}

function packExcerpts(
  scored: readonly ScoredPassage[],
  maxChars: number,
  queryTokens: readonly string[],
): StoredSourcePassage[] {
  const selected: StoredSourcePassage[] = []
  let used = 0
  for (const entry of scored) {
    if (entry.score === 0) {
      continue
    }
    const remaining = maxChars - used
    if (entry.passage.text.length <= remaining) {
      selected.push(entry.passage)
      used += entry.passage.text.length
    } else if (entry.passage.text.length > maxChars) {
      const text = excerptWindow(entry.passage.text, queryTokens, remaining)
      selected.push({ ...entry.passage, text })
      used += text.length
    } else {
      continue
    }
    if (used >= maxChars) {
      break
    }
  }
  return selected
}

function selectGroundingExcerpts(
  passages: readonly StoredSourcePassage[],
  query: string,
  maxChars?: number,
  options?: { excludeIds?: ReadonlySet<string> },
): StoredSourcePassage[] {
  const budget =
    typeof maxChars === 'number' && Number.isFinite(maxChars) ? maxChars : DEFAULT_GROUNDING_BUDGET
  const exclude = options?.excludeIds
  const eligible =
    exclude === undefined || exclude.size === 0
      ? passages
      : passages.filter((passage) => !exclude.has(passage.id))

  if (eligible.length === 0 || budget <= 0) {
    return []
  }

  const queryTokens = informativeTokens(query)
  if (queryTokens.length === 0) {
    return []
  }

  const pattern = queryTokenPattern(new Set(queryTokens))
  const scored = eligible.map((passage, index) => scoreOne(passage, index, pattern))
  scored.sort((left, right) => {
    if (right.score !== left.score) {
      return right.score - left.score
    }
    return left.index - right.index
  })
  return packExcerpts(scored, budget, queryTokens)
}

function selectExplicitGroundingExcerpts(
  passages: readonly StoredSourcePassage[],
  query: string,
  sourceIds: readonly string[],
  excludeIds: ReadonlySet<string>,
): StoredSourcePassage[] | undefined {
  const ids = [...new Set(sourceIds)]
  const budget = Math.floor(DEFAULT_GROUNDING_BUDGET / ids.length)
  if (budget < 1) return undefined
  const excerpts: StoredSourcePassage[] = []
  for (const id of ids) {
    const eligible = passages.filter(
      (passage) =>
        passage.sourceId === id && !excludeIds.has(passage.id) && passage.text.trim() !== '',
    )
    if (eligible.length === 0) return undefined
    const matches = selectGroundingExcerpts(eligible, query, budget)
    if (matches.length > 0) excerpts.push(...matches)
    else excerpts.push({ ...eligible[0]!, text: eligible[0]!.text.slice(0, budget) })
  }
  return excerpts
}

function createGroundingStore(db: DatabaseSync): GroundingStore {
  const projectExists = (projectId: string): boolean =>
    db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId) !== undefined

  return {
    isConfirmed: (projectId, provider, account) =>
      db
        .prepare(
          `SELECT 1 FROM grounding_confirmations
           WHERE project_id = ? AND provider = ? AND account = ?`,
        )
        .get(projectId, provider, account) !== undefined,

    confirm: (projectId, provider, account) => {
      if (!projectExists(projectId)) {
        return false
      }
      db.prepare(
        `INSERT INTO grounding_confirmations (project_id, provider, account, confirmed_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(project_id, provider, account) DO UPDATE SET
           confirmed_at = excluded.confirmed_at`,
      ).run(projectId, provider, account, Date.now())
      return true
    },
  }
}

export {
  createGroundingStore,
  migrateGrounding,
  selectExplicitGroundingExcerpts,
  selectGroundingExcerpts,
}
export type { GroundingStore, StoredSourcePassage }
