import type { DatabaseSync } from 'node:sqlite'

import type { ToolchainLanguage } from '@moko/agent-contract/execution-setup'
import { NEVER_FINISHES } from '@moko/agent-contract/prediction-checks'
import type {
  PredictionCheck,
  PredictionCheckOutcome,
  PredictionRun,
} from '@moko/agent-contract/prediction-checks'

interface PredictionSnippet {
  language: ToolchainLanguage
  code: string
}

type PredictionResult = 'recorded' | 'unknown' | 'settled' | 'already-predicted'

type RunResult = 'recorded' | 'unknown' | 'settled' | 'not-predicted'

interface PredictionCheckStore {
  attach(checkId: number, snippet: PredictionSnippet): void
  latest(chatId: string): PredictionCheck | undefined
  read(chatId: string, checkId: number): PredictionCheck | undefined
  recordPrediction(chatId: string, checkId: number, prediction: string): PredictionResult
  recordRun(chatId: string, checkId: number, run: PredictionRun): RunResult
}

interface CheckRow {
  id: number
  question: string
  outcome: PredictionCheckOutcome
  language: ToolchainLanguage
  code: string
  prediction: string | null
  run_status: PredictionRun['status'] | null
  output: string | null
  exit_code: number | null
  ran_at: number | null
}

function migratePredictionChecks(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE prediction_checks (
      check_id INTEGER PRIMARY KEY NOT NULL REFERENCES teaching_checks(id) ON DELETE CASCADE,
      language TEXT NOT NULL CHECK (language IN ('python', 'javascript')),
      code TEXT NOT NULL,
      prediction TEXT,
      predicted_at INTEGER,
      run_status TEXT CHECK (run_status IN ('completed', 'timed_out', 'unavailable')),
      output TEXT,
      exit_code INTEGER,
      ran_at INTEGER
    );
  `)
}

function normalizeOutput(text: string): string {
  return text
    .replaceAll('\r\n', '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/^\n+|\n+$/gu, '')
}

function predictionMatches(
  prediction: string,
  run: Pick<PredictionRun, 'status' | 'output'>,
): boolean {
  const predicted = normalizeOutput(prediction)
  if (run.status === 'timed_out') return predicted.toLowerCase() === NEVER_FINISHES.toLowerCase()
  return predicted === normalizeOutput(run.output)
}

const SELECT_CHECK = `
  SELECT t.id, t.question, t.outcome, p.language, p.code, p.prediction,
         p.run_status, p.output, p.exit_code, p.ran_at
  FROM prediction_checks p
  JOIN teaching_checks t ON t.id = p.check_id`

function toView(row: CheckRow): PredictionCheck {
  const run: PredictionRun | undefined =
    row.run_status === null || row.prediction === null
      ? undefined
      : {
          status: row.run_status,
          output: row.output ?? '',
          exitCode: row.exit_code,
          ranAt: row.ran_at ?? 0,
        }
  return {
    id: row.id,
    question: row.question,
    language: row.language,
    code: row.code,
    outcome: row.outcome,
    ...(row.prediction !== null ? { prediction: row.prediction } : {}),
    ...(run !== undefined ? { run } : {}),
  }
}

function createPredictionCheckStore(db: DatabaseSync): PredictionCheckStore {
  const row = (chatId: string, checkId: number) =>
    db.prepare(`${SELECT_CHECK} WHERE t.chat_id = ? AND t.id = ?`).get(chatId, checkId) as
      | CheckRow
      | undefined

  return {
    attach: (checkId, snippet) => {
      db.prepare('INSERT INTO prediction_checks (check_id, language, code) VALUES (?, ?, ?)').run(
        checkId,
        snippet.language,
        snippet.code,
      )
    },
    latest: (chatId) => {
      const found = db
        .prepare(`${SELECT_CHECK} WHERE t.chat_id = ? ORDER BY t.id DESC LIMIT 1`)
        .get(chatId) as CheckRow | undefined
      return found === undefined ? undefined : toView(found)
    },
    read: (chatId, checkId) => {
      const found = row(chatId, checkId)
      return found === undefined ? undefined : toView(found)
    },
    recordPrediction: (chatId, checkId, prediction) => {
      const found = row(chatId, checkId)
      if (found === undefined) return 'unknown'
      if (found.outcome !== 'pending') return 'settled'
      if (found.prediction !== null) return 'already-predicted'
      db.prepare(
        'UPDATE prediction_checks SET prediction = ?, predicted_at = ? WHERE check_id = ?',
      ).run(prediction, Date.now(), checkId)
      return 'recorded'
    },
    recordRun: (chatId, checkId, run) => {
      const found = row(chatId, checkId)
      if (found === undefined) return 'unknown'
      if (found.outcome !== 'pending') return 'settled'
      if (found.prediction === null) return 'not-predicted'
      db.prepare(
        `UPDATE prediction_checks SET run_status = ?, output = ?, exit_code = ?, ran_at = ?
         WHERE check_id = ?`,
      ).run(run.status, run.output, run.exitCode, run.ranAt, checkId)
      if (run.status !== 'unavailable') {
        const outcome = predictionMatches(found.prediction, run) ? 'answered' : 'missed'
        db.prepare(
          `UPDATE teaching_checks SET outcome = ? WHERE id = ? AND outcome = 'pending'`,
        ).run(outcome, checkId)
      }
      return 'recorded'
    },
  }
}

export { createPredictionCheckStore, migratePredictionChecks, predictionMatches }
export type { PredictionCheckStore, PredictionResult, PredictionSnippet, RunResult }
