/**
 * Project-source grounding (#97): confirmation store and deterministic
 * excerpt selection for grounded turns. Eligibility / recipient policy lives
 * on the agent side; this module owns SQLite confirmations + lexical rank.
 *
 * Wire via {@link createGroundingStore} on the shared learning db; call
 * {@link migrateGrounding} from the learning schema ladder (v7). Chat
 * integration consumes these APIs; this module has no HTTP surface.
 */

/* oxlint-disable import/no-nodejs-modules -- learning store is Node/SQLite only */
import type { DatabaseSync } from 'node:sqlite'
/* oxlint-enable import/no-nodejs-modules */

/** One Project-source passage eligible for lexical excerpt selection. */
interface StoredSourcePassage {
  /** Stable store id; model-facing only — never learner source metadata. */
  id: string
  sourceId: string
  sourceName: string
  text: string
  page?: number
}

/** Project-scoped grounding confirmation API bound to one learning database. */
interface GroundingStore {
  isConfirmed: (projectId: string, provider: string, account: string) => boolean
  /**
   * Records source-excerpt confirmation for the account on this Project.
   * Returns false when the Project is unknown (no row written).
   */
  confirm: (projectId: string, provider: string, account: string) => boolean
}

/**
 * Creates the grounding_confirmations table. Run once from the learning
 * user_version ladder (sibling store owner).
 *
 * @param {DatabaseSync} db - shared learning database handle
 * @returns {void}
 */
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

/** Low-information tokens dropped from the learner-message query. */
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

/**
 * Lowercase alphanumeric tokens; empty input yields no tokens.
 *
 * @param {string} text - free text to tokenize
 * @returns {string[]} ordered lowercase word tokens
 */
function tokenize(text: string): string[] {
  const matches = text.match(WORD_TOKEN)
  if (matches === null) {
    return []
  }
  return matches.map((token) => token.toLowerCase())
}

/**
 * Informative query tokens from the grounding query string.
 * Callers choose the string (learner message, or goal/problem text for
 * synthetic practice/feedback actions).
 *
 * @param {string} query - grounding query text
 * @returns {string[]} non-stopword tokens length ≥ 2
 */
function informativeTokens(query: string): string[] {
  return tokenize(query).filter((token) => token.length >= 2 && STOPWORDS[token] !== true)
}

interface ScoredPassage {
  passage: StoredSourcePassage
  index: number
  score: number
}

/**
 * Scores one passage by shared query-token hits.
 *
 * @param {StoredSourcePassage} passage - candidate Project passage
 * @param {number} index - input order index (tie-break)
 * @param {ReadonlySet<string>} querySet - unique query tokens
 * @returns {ScoredPassage} scored row
 */
function scoreOne(
  passage: StoredSourcePassage,
  index: number,
  querySet: ReadonlySet<string>,
): ScoredPassage {
  if (querySet.size === 0) {
    return { passage, index, score: 0 }
  }
  let score = 0
  for (const token of tokenize(passage.text)) {
    if (querySet.has(token)) {
      score += 1
    }
  }
  return { passage, index, score }
}

/**
 * Whether a scored passage may enter the packed excerpt set.
 *
 * @param {ScoredPassage} entry - scored passage
 * @param {number} remaining - remaining character budget
 * @returns {boolean} true when the whole passage fits and has score
 */
function canPack(entry: ScoredPassage, remaining: number): boolean {
  if (entry.score === 0) {
    return false
  }
  return entry.passage.text.length <= remaining
}

/**
 * Packs whole scored passages under a char budget in rank order.
 *
 * @param {readonly ScoredPassage[]} scored - passages sorted by score then index
 * @param {number} maxChars - character budget
 * @returns {StoredSourcePassage[]} selected original passage objects
 */
function packExcerpts(scored: readonly ScoredPassage[], maxChars: number): StoredSourcePassage[] {
  const selected: StoredSourcePassage[] = []
  let used = 0
  for (const entry of scored) {
    if (!canPack(entry, maxChars - used)) {
      continue
    }
    selected.push(entry.passage)
    used += entry.passage.text.length
    if (used >= maxChars) {
      break
    }
  }
  return selected
}

/**
 * Lexical rank of Project-source passages against a query string. Callers
 * pass the learner message for normal turns, or Project goal / problem text
 * for synthetic practice and feedback actions. Stopwords and single-character
 * tokens are dropped. Requires at least one informative query token and a
 * positive score before any passage is selected. Deterministic tie order is
 * the input order. Packs whole passages under a fixed char budget and returns
 * the original objects. Optional excludeIds drops solution-passage refs while
 * a problem is active/left.
 *
 * @param {readonly StoredSourcePassage[]} passages - Project passages in store order
 * @param {string} query - grounding query text
 * @param {number} [maxChars] - character budget for packed excerpts
 * @param {{ excludeIds?: ReadonlySet<string> }} [options] - withhold set
 * @returns {StoredSourcePassage[]} selected original passage objects
 */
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

  const querySet = new Set(queryTokens)
  const scored = eligible.map((passage, index) => scoreOne(passage, index, querySet))
  scored.sort((left, right) => {
    if (right.score !== left.score) {
      return right.score - left.score
    }
    return left.index - right.index
  })
  return packExcerpts(scored, budget)
}

/**
 * Binds confirmation reads/writes to one learning database.
 *
 * @param {DatabaseSync} db - shared learning database handle
 * @returns {GroundingStore} grounding confirmation API
 */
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

export { createGroundingStore, migrateGrounding, selectGroundingExcerpts }
export type { GroundingStore, StoredSourcePassage }
