import type { DatabaseSync } from 'node:sqlite'

import type { AttemptOutcome } from '@moko/agent-contract'

const CONCEPT_TAG_SOFT_CAP = 20
const CONCEPT_TAGS_PER_PROBLEM = 2
const CONCEPT_TAG_MAX_LENGTH = 40
const DEMONSTRATED_WINDOW = 2
const PATH_TAG_HEADROOM = 10
const MISCONCEPTION_MAX_LENGTH = 160
const ATTEMPT_OUTCOMES: readonly AttemptOutcome[] = ['solved', 'partial', 'not_yet']

type CheckOutcome = 'pending' | 'answered' | 'missed' | 'skipped'

interface ScopeAttempt {
  attemptId: string
  problemId: string
  help: 'independent' | 'assisted'
  outcome: AttemptOutcome | 'unknown'
  misconception?: string
  corrected: boolean
  reused: boolean
}

interface ScopeTagState {
  tag: string
  attempts: ScopeAttempt[]
  checks: CheckOutcome[]
}

interface PriorKnowledgeAttempt extends ScopeAttempt {
  originProject: string
  tags: string[]
}

interface ScopeState {
  tags: string[]
  byTag: ScopeTagState[]
  priorKnowledge: PriorKnowledgeAttempt[]
  untagged: ScopeAttempt[]
}

interface Scope {
  kind: 'project' | 'chat'
  id: string
}

interface AttemptFactRow {
  attempt_id: string
  problem_id: string
  classification: 'independent' | 'assisted'
  outcome: AttemptOutcome | null
  misconception: string | null
}

interface AmendmentRow {
  outcome: AttemptOutcome | null
  misconception: string | null
}

function migrateScopeState(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE concept_tags (
      problem_id TEXT NOT NULL REFERENCES practice_problems(id) ON DELETE CASCADE,
      tag TEXT NOT NULL,
      PRIMARY KEY (problem_id, tag)
    );
    CREATE INDEX idx_concept_tags_tag ON concept_tags(tag);

    ALTER TABLE practice_attempts
      ADD COLUMN outcome TEXT CHECK (outcome IN ('solved', 'partial', 'not_yet'));
    ALTER TABLE practice_attempts ADD COLUMN misconception TEXT;
    ALTER TABLE feedback_corrections
      ADD COLUMN outcome TEXT CHECK (outcome IN ('solved', 'partial', 'not_yet'));
    ALTER TABLE feedback_corrections ADD COLUMN misconception TEXT;

    CREATE TABLE teaching_checks_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      scope_key TEXT NOT NULL,
      tag TEXT,
      question TEXT NOT NULL,
      outcome TEXT NOT NULL CHECK (outcome IN ('pending', 'skipped', 'answered', 'missed')),
      created_at INTEGER NOT NULL
    );
    INSERT INTO teaching_checks_new (id, chat_id, scope_key, tag, question, outcome, created_at)
      SELECT t.id, t.chat_id, COALESCE(c.project_id, t.chat_id), NULL, t.question, t.outcome,
             t.created_at
      FROM teaching_checks t
      JOIN chats c ON c.id = t.chat_id;
    DROP TABLE teaching_checks;
    ALTER TABLE teaching_checks_new RENAME TO teaching_checks;
    CREATE INDEX idx_teaching_checks_scope ON teaching_checks(scope_key, id);
  `)
}

function migratePathTags(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE project_path_tags (
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      tag TEXT NOT NULL,
      PRIMARY KEY (project_id, tag)
    );
  `)
}

function seedPathTags(db: DatabaseSync, projectId: string, raw: readonly string[]): void {
  const insert = db.prepare(
    'INSERT OR IGNORE INTO project_path_tags (project_id, tag) VALUES (?, ?)',
  )
  for (const value of raw) {
    const tag = normalizeConceptTag(value)
    if (tag !== undefined) insert.run(projectId, tag)
  }
}

function pathTags(db: DatabaseSync, scope: Scope): string[] {
  if (scope.kind !== 'project') return []
  const rows = db
    .prepare('SELECT tag FROM project_path_tags WHERE project_id = ? ORDER BY rowid ASC')
    .all(scope.id) as { tag: string }[]
  return rows.map((row) => row.tag)
}

function tagSoftCap(db: DatabaseSync, scope: Scope): number {
  const seeded = pathTags(db, scope).length
  return seeded === 0 ? CONCEPT_TAG_SOFT_CAP : seeded + PATH_TAG_HEADROOM
}

function normalizeConceptTag(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const tag = raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, CONCEPT_TAG_MAX_LENGTH)
    .replace(/-+$/u, '')
  return tag.length > 0 ? tag : undefined
}

function normalizeConceptTags(raw: readonly unknown[]): string[] {
  const tags: string[] = []
  for (const value of raw) {
    const tag = normalizeConceptTag(value)
    if (tag !== undefined && !tags.includes(tag)) tags.push(tag)
    if (tags.length === CONCEPT_TAGS_PER_PROBLEM) break
  }
  return tags
}

function normalizeMisconception(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const line = raw.replace(/\s+/gu, ' ').trim()
  if (line.length === 0) return undefined
  return line.length <= MISCONCEPTION_MAX_LENGTH
    ? line
    : `${line.slice(0, MISCONCEPTION_MAX_LENGTH - 1)}…`
}

function isAttemptOutcome(value: unknown): value is AttemptOutcome {
  return ATTEMPT_OUTCOMES.includes(value as AttemptOutcome)
}

function isIndependentSolve(attempt: ScopeAttempt): boolean {
  return attempt.help === 'independent' && attempt.outcome === 'solved'
}

function isDemonstrated(attempts: readonly ScopeAttempt[]): boolean {
  const last = attempts.slice(-DEMONSTRATED_WINDOW)
  return last.length === DEMONSTRATED_WINDOW && last.every(isIndependentSolve)
}

function scopeOfChat(db: DatabaseSync, chatId: string): Scope | undefined {
  const row = db.prepare('SELECT project_id FROM chats WHERE id = ?').get(chatId) as
    | { project_id: string | null }
    | undefined
  if (row === undefined) return undefined
  return row.project_id === null
    ? { kind: 'chat', id: chatId }
    : { kind: 'project', id: row.project_id }
}

function scopeChatsClause(scope: Scope): string {
  return scope.kind === 'project' ? 'c.project_id = ?' : 'c.id = ?'
}

function scopeTags(db: DatabaseSync, scope: Scope): string[] {
  const rows = db
    .prepare(
      `SELECT t.tag AS tag
       FROM concept_tags t
       JOIN practice_problems p ON p.id = t.problem_id
       JOIN chats c ON c.id = p.chat_id
       WHERE ${scopeChatsClause(scope)}
       GROUP BY t.tag
       ORDER BY MIN(t.rowid) ASC`,
    )
    .all(scope.id) as { tag: string }[]
  return [...new Set([...pathTags(db, scope), ...rows.map((row) => row.tag)])]
}

function writeProblemTags(
  db: DatabaseSync,
  scope: Scope,
  problemId: string,
  raw: readonly string[],
): void {
  const known = scopeTags(db, scope)
  const cap = tagSoftCap(db, scope)
  const insert = db.prepare('INSERT OR IGNORE INTO concept_tags (problem_id, tag) VALUES (?, ?)')
  for (const tag of normalizeConceptTags(raw)) {
    if (!known.includes(tag)) {
      if (known.length >= cap) continue
      known.push(tag)
    }
    insert.run(problemId, tag)
  }
}

function problemTags(db: DatabaseSync, problemId: string): string[] {
  const rows = db
    .prepare('SELECT tag FROM concept_tags WHERE problem_id = ? ORDER BY rowid ASC')
    .all(problemId) as { tag: string }[]
  return rows.map((row) => row.tag)
}

function conceptTagsFor(db: DatabaseSync, problemIds: readonly string[]): string[] {
  const tags: string[] = []
  for (const problemId of problemIds) {
    for (const tag of problemTags(db, problemId)) {
      if (!tags.includes(tag)) tags.push(tag)
    }
  }
  return tags
}

function toScopeAttempt(db: DatabaseSync, row: AttemptFactRow, reused: boolean): ScopeAttempt {
  const amendments = db
    .prepare(
      `SELECT outcome, misconception FROM feedback_corrections
       WHERE attempt_id = ? ORDER BY created_at ASC, rowid ASC`,
    )
    .all(row.attempt_id) as unknown as AmendmentRow[]
  let outcome = row.outcome
  let misconception = row.misconception
  for (const amendment of amendments) {
    outcome = amendment.outcome ?? outcome
    misconception = amendment.misconception ?? misconception
  }
  return {
    attemptId: row.attempt_id,
    problemId: row.problem_id,
    help: row.classification,
    outcome: outcome ?? 'unknown',
    ...(misconception !== null ? { misconception } : {}),
    corrected: amendments.length > 0,
    reused,
  }
}

const ATTEMPT_FACTS = `
  SELECT a.id AS attempt_id, a.problem_id AS problem_id, a.classification AS classification,
         a.outcome AS outcome, a.misconception AS misconception
  FROM practice_attempts a
  JOIN practice_problems p ON p.id = a.problem_id
  JOIN chats c ON c.id = p.chat_id`

function projectScopeState(
  db: DatabaseSync,
  scope: Scope,
  reused: readonly { attemptId: string; originProject: string }[] = [],
): ScopeState {
  const tags = scopeTags(db, scope)
  const rows = db
    .prepare(
      `${ATTEMPT_FACTS} WHERE ${scopeChatsClause(scope)} ORDER BY p.created_at ASC, p.rowid ASC`,
    )
    .all(scope.id) as unknown as AttemptFactRow[]
  const byTag = new Map<string, ScopeTagState>(
    tags.map((tag) => [tag, { tag, attempts: [], checks: [] }]),
  )
  const untagged: ScopeAttempt[] = []
  for (const row of rows) {
    const attempt = toScopeAttempt(db, row, false)
    const attemptTags = problemTags(db, row.problem_id)
    if (attemptTags.length === 0) untagged.push(attempt)
    for (const tag of attemptTags) byTag.get(tag)?.attempts.push(attempt)
  }
  const checks = db
    .prepare(
      `SELECT tag, outcome FROM teaching_checks
       WHERE scope_key = ? AND tag IS NOT NULL ORDER BY id ASC`,
    )
    .all(scope.id) as { tag: string; outcome: CheckOutcome }[]
  for (const check of checks) byTag.get(check.tag)?.checks.push(check.outcome)

  const fact = db.prepare(`${ATTEMPT_FACTS} WHERE a.id = ?`)
  const priorKnowledge: PriorKnowledgeAttempt[] = []
  for (const { attemptId, originProject } of reused) {
    const row = fact.get(attemptId) as AttemptFactRow | undefined
    if (row === undefined) continue
    priorKnowledge.push({
      ...toScopeAttempt(db, row, true),
      originProject,
      tags: problemTags(db, row.problem_id),
    })
  }
  return { tags, byTag: [...byTag.values()], priorKnowledge, untagged }
}

export {
  CONCEPT_TAG_SOFT_CAP,
  DEMONSTRATED_WINDOW,
  conceptTagsFor,
  isAttemptOutcome,
  isDemonstrated,
  isIndependentSolve,
  migratePathTags,
  seedPathTags,
  migrateScopeState,
  normalizeConceptTag,
  normalizeConceptTags,
  normalizeMisconception,
  problemTags,
  projectScopeState,
  scopeOfChat,
  scopeTags,
  writeProblemTags,
}
export type { CheckOutcome, PriorKnowledgeAttempt, Scope, ScopeAttempt, ScopeState, ScopeTagState }
