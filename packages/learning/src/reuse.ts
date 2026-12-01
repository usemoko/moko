/** Cross-Project attempt selection, consent, and Focus dependency tracking (#99). */
/* oxlint-disable import/no-nodejs-modules -- learning store is Node/SQLite only */
import type { DatabaseSync } from 'node:sqlite'
/* oxlint-enable import/no-nodejs-modules */

import { projectAttempt } from './attempt-projection.js'
import type { AttemptProjection } from './attempt-projection.js'

/** Safe outbound projection. `directGoal` is a local eligibility gate, not a progress judgement. */
interface ReuseAttempt {
  attemptId: string
  originProjectId: string
  originProject: string
  statement: string
  response: string
  classification: 'independent' | 'assisted'
  help: { kind: 'hint' | 'clarification'; text: string }[]
  feedback: string | null
  corrections: { text: string }[]
  directGoal: boolean
}

/** Cross-Project reuse API bound to one learning database. */
interface ReuseStore {
  /**
   * Rank submitted attempts from other Projects against `query`, deriving the
   * current goal internally. Bounded, deterministic. Each row is a safe
   * outbound projection (no account keys). Empty when the Project is unknown
   * or no other-Project attempt scores.
   */
  select: (projectId: string, query: string) => ReuseAttempt[]
  /** Whether this Project may send reused attempts to the account. */
  isConfirmed: (projectId: string, provider: string, account: string) => boolean
  /**
   * Records reused-attempt confirmation for the account on this Project.
   * Returns false when the Project is unknown (no row written).
   */
  confirm: (projectId: string, provider: string, account: string) => boolean
  /**
   * Replace the Focus dependency index for a Project. Records every attempt id
   * the interpretation relied on — own-Project and reused — so a later attempt
   * delete invalidates the recap via trigger. Returns false and leaves prior
   * rows untouched when any id is unknown (caller may roll back a surrounding
   * transaction).
   */
  replaceFocusDependencies: (projectId: string, attemptIds: readonly string[]) => boolean
  /** Attempt ids currently indexed for a Project Focus interpretation. */
  focusDependencyIds: (projectId: string) => string[]
  /**
   * Safe provider projection of one reused attempt for this Project.
   * Undefined when the attempt is missing, belongs to this Project, or sits in
   * a Standalone chat (reuse draws only from other Projects).
   */
  projectForReuse: (projectId: string, attemptId: string) => ReuseAttempt | undefined
}

/** Candidate row used during local rank (before full projection). */
interface CandidateRow {
  attempt_id: string
  statement: string
  response: string
  origin_project_id: string
  origin_project: string
}

const REUSE_LIMIT = 8
const REUSE_TEXT_BUDGET = 12_000
// Only the most recent submitted attempts enter local ranking; no provider is involved.
const RANK_LIMIT = 256
const WORD_TOKEN = /[\p{L}\p{N}]+/gu
const STOPWORDS = new Set(
  'an and are as at be by can do does for from how if in is it learn learning me my of on or our so that the their then there this to understand up want we what when where which who why with you your'.split(
    ' ',
  ),
)

/** Schema v12; applied from the learning migration ladder. */
function migrateReuse(db: DatabaseSync): void {
  db.exec(`
    ALTER TABLE messages ADD COLUMN reused_evidence INTEGER NOT NULL DEFAULT 0;

    CREATE TABLE reuse_confirmations (
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      account TEXT NOT NULL,
      confirmed_at INTEGER NOT NULL,
      PRIMARY KEY (project_id, provider, account)
    );

    CREATE TABLE project_focus_attempts (
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      attempt_id TEXT NOT NULL REFERENCES practice_attempts(id) ON DELETE CASCADE,
      PRIMARY KEY (project_id, attempt_id)
    );
    CREATE INDEX idx_project_focus_attempts_attempt
      ON project_focus_attempts(attempt_id);

    CREATE INDEX idx_submitted_problems_recent
      ON practice_problems(created_at DESC, id DESC) WHERE status = 'submitted';

    -- Pre-reuse recaps could only depend on attempts from their own Project.
    INSERT INTO project_focus_attempts (project_id, attempt_id)
      SELECT r.project_id, a.id
      FROM project_focus_recaps r
      JOIN chats c ON c.project_id = r.project_id
      JOIN practice_problems p ON p.chat_id = c.id
      JOIN practice_attempts a ON a.problem_id = p.id;

    CREATE TRIGGER trg_invalidate_project_focus_on_attempt_delete
    BEFORE DELETE ON practice_attempts
    BEGIN
      DELETE FROM project_focus_recaps
      WHERE project_id IN (
        SELECT project_id FROM project_focus_attempts WHERE attempt_id = OLD.id
      );
    END;

    CREATE TRIGGER trg_prune_project_focus_dependencies
    AFTER DELETE ON project_focus_recaps
    BEGIN
      DELETE FROM project_focus_attempts WHERE project_id = OLD.project_id;
    END;
  `)
}

function informativeTokens(text: string): Set<string> {
  const tokens = new Set<string>()
  for (const match of text.toLowerCase().match(WORD_TOKEN) ?? []) {
    if (match.length >= 2 && !STOPWORDS.has(match)) tokens.add(match)
  }
  return tokens
}

function overlap(tokens: ReadonlySet<string>, query: ReadonlySet<string>): number {
  let score = 0
  for (const token of tokens) {
    if (query.has(token)) score += 1
  }
  return score
}

/** Single shared terms are usually groundwork, not a direct test of a multi-term goal. */
function isDirectGoal(hits: number, goalSize: number): boolean {
  const minimum = goalSize <= 2 ? goalSize : Math.max(2, Math.ceil(goalSize * 0.4))
  return goalSize > 0 && hits >= minimum
}

/** Explicit allowlist; the inspect projection also carries private attribution. */
function toSafeReuseAttempt(
  body: AttemptProjection,
  origin: Pick<CandidateRow, 'origin_project_id' | 'origin_project'>,
  directGoal: boolean,
): ReuseAttempt {
  return {
    attemptId: body.attemptId,
    originProjectId: origin.origin_project_id,
    originProject: origin.origin_project,
    statement: body.statement,
    response: body.response,
    classification: body.classification,
    help: body.help.map((entry) => ({ kind: entry.kind, text: entry.text })),
    feedback: body.feedback?.text ?? null,
    corrections: body.corrections.map((entry) => ({ text: entry.text })),
    directGoal,
  }
}

function selectReuseAttempts(db: DatabaseSync, projectId: string, query: string): ReuseAttempt[] {
  const project = db.prepare('SELECT goal FROM projects WHERE id = ?').get(projectId) as
    | { goal: string }
    | undefined
  if (project === undefined) return []
  const goal = informativeTokens(project.goal)
  const rank = informativeTokens(query)
  for (const token of goal) rank.add(token)
  if (rank.size === 0) return []

  const candidates = db
    .prepare(
      `SELECT a.id AS attempt_id, p.statement, a.response,
              pr.id AS origin_project_id, pr.title AS origin_project
       FROM practice_problems p
       JOIN practice_attempts a ON a.problem_id = p.id
       JOIN chats c ON c.id = p.chat_id
       JOIN projects pr ON pr.id = c.project_id
       WHERE p.status = 'submitted' AND pr.id <> ?
         AND length(p.statement) + length(a.response) <= ?
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT ?`,
    )
    .all(projectId, REUSE_TEXT_BUDGET, RANK_LIMIT) as unknown as CandidateRow[]
  const scored = candidates.map((candidate) => {
    const statement = informativeTokens(candidate.statement)
    return {
      candidate,
      score: 2 * overlap(statement, rank) + overlap(informativeTokens(candidate.response), rank),
      directGoal: isDirectGoal(overlap(statement, goal), goal.size),
    }
  })
  scored.sort((left, right) => right.score - left.score)

  const selected: ReuseAttempt[] = []
  let remaining = REUSE_TEXT_BUDGET
  for (const { candidate, score, directGoal } of scored) {
    if (score === 0 || selected.length === REUSE_LIMIT || remaining === 0) break
    const body = projectAttempt(db, candidate.attempt_id)
    if (body === undefined) continue
    let size = body.statement.length + body.response.length + candidate.origin_project.length
    size += body.feedback?.text.length ?? 0
    for (const entry of body.help) size += entry.text.length
    for (const entry of body.corrections) size += entry.text.length
    if (size > remaining) continue
    selected.push(toSafeReuseAttempt(body, candidate, directGoal))
    remaining -= size
  }
  return selected
}

function createReuseStore(db: DatabaseSync): ReuseStore {
  return {
    select: (projectId, query) => selectReuseAttempts(db, projectId, query),

    isConfirmed: (projectId, provider, account) =>
      db
        .prepare(
          `SELECT 1 FROM reuse_confirmations
           WHERE project_id = ? AND provider = ? AND account = ?`,
        )
        .get(projectId, provider, account) !== undefined,

    confirm: (projectId, provider, account) => {
      const result = db
        .prepare(
          `INSERT INTO reuse_confirmations (project_id, provider, account, confirmed_at)
           SELECT id, ?, ?, ? FROM projects WHERE id = ?
           ON CONFLICT(project_id, provider, account) DO UPDATE SET
             confirmed_at = excluded.confirmed_at`,
        )
        .run(provider, account, Date.now(), projectId)
      return Number(result.changes) > 0
    },

    replaceFocusDependencies: (projectId, attemptIds) => {
      if (db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId) === undefined) {
        return false
      }
      const unique = new Set(attemptIds)
      const exists = db.prepare('SELECT 1 FROM practice_attempts WHERE id = ?')
      for (const id of unique) {
        if (exists.get(id) === undefined) return false
      }
      // Same connection: parent wraps in a transaction when pairing with recap save.
      db.prepare(`DELETE FROM project_focus_attempts WHERE project_id = ?`).run(projectId)
      const insert = db.prepare(
        `INSERT INTO project_focus_attempts (project_id, attempt_id) VALUES (?, ?)`,
      )
      for (const id of unique) {
        insert.run(projectId, id)
      }
      return true
    },

    focusDependencyIds: (projectId) => {
      const rows = db
        .prepare(
          `SELECT attempt_id FROM project_focus_attempts
           WHERE project_id = ?
           ORDER BY attempt_id ASC`,
        )
        .all(projectId) as unknown as { attempt_id: string }[]
      return rows.map((row) => row.attempt_id)
    },

    projectForReuse: (projectId, attemptId) => {
      const origin = db
        .prepare(
          `SELECT origin.id AS origin_project_id, origin.title AS origin_project, destination.goal
           FROM practice_attempts a
           JOIN practice_problems p ON p.id = a.problem_id
           JOIN chats c ON c.id = p.chat_id
           JOIN projects origin ON origin.id = c.project_id
           JOIN projects destination ON destination.id = ?
           WHERE a.id = ? AND p.status = 'submitted' AND origin.id <> destination.id`,
        )
        .get(projectId, attemptId) as
        | (Pick<CandidateRow, 'origin_project_id' | 'origin_project'> & { goal: string })
        | undefined
      if (origin === undefined) return
      const body = projectAttempt(db, attemptId)
      if (body === undefined) return
      const goal = informativeTokens(origin.goal)
      const directGoal = isDirectGoal(overlap(informativeTokens(body.statement), goal), goal.size)
      return toSafeReuseAttempt(body, origin, directGoal)
    },
  }
}

export { createReuseStore, migrateReuse }
export type { ReuseAttempt, ReuseStore }
