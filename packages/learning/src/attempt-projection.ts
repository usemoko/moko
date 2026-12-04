/* oxlint-disable import/no-nodejs-modules -- learning store is Node/SQLite only */
import type { DatabaseSync } from 'node:sqlite'

import type { AttemptOutcome } from '@moko/agent-contract'
import type { FocusAttemptInspect, FocusFeedbackCorrection } from '@moko/agent-contract/focus'

type AttemptProjection = FocusAttemptInspect

interface AttemptOwnerRow {
  attempt_id: string
  problem_id: string
  chat_id: string
  statement: string
  response: string
  classification: 'independent' | 'assisted'
  feedback_text: string | null
  feedback_provider: string | null
  feedback_account: string | null
  feedback_model: string | null
  outcome: AttemptOutcome | null
  misconception: string | null
}

interface HelpRow {
  kind: 'hint' | 'clarification'
  text: string
  created_at: number
}

interface CorrectionRow {
  id: string
  text: string
  provider: string
  account: string
  model: string
  created_at: number
  outcome: AttemptOutcome | null
  misconception: string | null
}

function migrateFeedbackCorrections(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS feedback_corrections (
      id TEXT PRIMARY KEY NOT NULL,
      attempt_id TEXT NOT NULL REFERENCES practice_attempts(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      provider TEXT NOT NULL,
      account TEXT NOT NULL,
      model TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_feedback_corrections_attempt
      ON feedback_corrections(attempt_id, created_at, id);
  `)
}

function loadAttemptOwner(db: DatabaseSync, attemptId: string): AttemptOwnerRow | undefined {
  return db
    .prepare(
      `SELECT a.id AS attempt_id, a.problem_id AS problem_id, p.chat_id AS chat_id,
              p.statement AS statement, a.response AS response,
              a.classification AS classification,
              a.feedback_text AS feedback_text,
              a.feedback_provider AS feedback_provider,
              a.feedback_account AS feedback_account,
              a.feedback_model AS feedback_model,
              a.outcome AS outcome, a.misconception AS misconception
       FROM practice_attempts a
       INNER JOIN practice_problems p ON p.id = a.problem_id
       WHERE a.id = ?`,
    )
    .get(attemptId) as AttemptOwnerRow | undefined
}

function loadAcceptedHelp(db: DatabaseSync, problemId: string): HelpRow[] {
  return db
    .prepare(
      `SELECT kind, text, created_at FROM practice_help
       WHERE problem_id = ? ORDER BY id ASC`,
    )
    .all(problemId) as unknown as HelpRow[]
}

function loadCorrections(db: DatabaseSync, attemptId: string): FocusFeedbackCorrection[] {
  const rows = db
    .prepare(
      `SELECT id, text, provider, account, model, created_at, outcome, misconception
       FROM feedback_corrections
       WHERE attempt_id = ?
       ORDER BY created_at ASC, id ASC`,
    )
    .all(attemptId) as unknown as CorrectionRow[]
  return rows.map((row) => ({
    id: row.id,
    text: row.text,
    provider: row.provider,
    account: row.account,
    model: row.model,
    createdAt: row.created_at,
    ...(row.outcome !== null ? { outcome: row.outcome } : {}),
    ...(row.misconception !== null ? { misconception: row.misconception } : {}),
  }))
}

function projectAttempt(db: DatabaseSync, attemptId: string): AttemptProjection | undefined {
  const row = loadAttemptOwner(db, attemptId)
  if (row === undefined) {
    return
  }
  const feedback =
    row.feedback_text !== null &&
    row.feedback_provider !== null &&
    row.feedback_account !== null &&
    row.feedback_model !== null
      ? {
          text: row.feedback_text,
          provider: row.feedback_provider,
          account: row.feedback_account,
          model: row.feedback_model,
          ...(row.outcome !== null ? { outcome: row.outcome } : {}),
          ...(row.misconception !== null ? { misconception: row.misconception } : {}),
        }
      : null
  return {
    attemptId: row.attempt_id,
    problemId: row.problem_id,
    statement: row.statement,
    response: row.response,
    classification: row.classification,
    help: loadAcceptedHelp(db, row.problem_id).map((entry) => ({
      kind: entry.kind,
      text: entry.text,
      createdAt: entry.created_at,
    })),
    feedback,
    corrections: loadCorrections(db, attemptId),
  }
}

function attemptChatId(db: DatabaseSync, attemptId: string): string | undefined {
  return loadAttemptOwner(db, attemptId)?.chat_id
}

function appendFeedbackCorrection(input: {
  db: DatabaseSync
  attemptId: string
  id: string
  text: string
  provider: string
  account: string
  model: string
  outcome?: AttemptOutcome
  misconception?: string
}): boolean {
  const { db, attemptId, id, text, provider, account, model } = input
  const row = loadAttemptOwner(db, attemptId)
  if (row === undefined || row.feedback_text === null) {
    return false
  }
  const trimmed = text.trim()
  if (trimmed.length === 0 || id.trim().length === 0) {
    return false
  }
  try {
    db.prepare(
      `INSERT INTO feedback_corrections
         (id, attempt_id, text, provider, account, model, created_at, outcome, misconception)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      attemptId,
      trimmed,
      provider,
      account,
      model,
      Date.now(),
      input.outcome ?? null,
      input.misconception ?? null,
    )
    return true
  } catch {
    return false
  }
}

export {
  appendFeedbackCorrection,
  attemptChatId,
  loadCorrections,
  migrateFeedbackCorrections,
  projectAttempt,
}
export type { AttemptProjection }
