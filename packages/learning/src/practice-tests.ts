import type { DatabaseSync } from 'node:sqlite'

import type { ToolchainLanguage } from '@moko/agent-contract/execution-setup'
import type { PracticeTests } from '@moko/agent-contract/practice-tests'

import { combineVerdict, hiddenSummary, latestRun } from './test-verdict.js'
import type { AttemptVerdict, ModelVerdict, TestKind, TestRun } from './test-verdict.js'

interface PracticeTestCase {
  id: string
  kind: TestKind
  hidden: boolean
  stdin: string
  expectedStdout: string
  budgetMs?: number
}

interface ProblemTests {
  language: ToolchainLanguage
  validated: boolean
  cases: PracticeTestCase[]
}

interface TestRunEvidence {
  status: TestRun['status']
  visible: (PracticeTestCase & { passed: boolean })[]
  hidden: { passed: number; total: number; performanceFailed: number }
}

interface PracticeTestStore {
  read(problemId: string): ProblemTests | undefined
  markValidated(problemId: string, cases: readonly PracticeTestCase[]): void
  appendRun(run: TestRun): void
  runs(attemptId: string): TestRun[]
  latest(attemptId: string): TestRun | undefined
  view(problemId: string, attemptId?: string): PracticeTests | undefined
  evidence(problemId: string, attemptId: string): TestRunEvidence | undefined
}

interface TestsRow {
  language: ToolchainLanguage
  validated: number
  cases: string
}

interface RunRow {
  id: string
  attempt_id: string
  started_at: number
  status: TestRun['status']
  results: string
}

function migratePracticeTests(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE practice_tests (
      problem_id TEXT PRIMARY KEY NOT NULL REFERENCES practice_problems(id) ON DELETE CASCADE,
      language TEXT NOT NULL CHECK (language IN ('python', 'javascript')),
      validated INTEGER NOT NULL DEFAULT 0,
      cases TEXT NOT NULL
    );
    CREATE TABLE practice_test_runs (
      id TEXT PRIMARY KEY NOT NULL,
      attempt_id TEXT NOT NULL REFERENCES practice_attempts(id) ON DELETE CASCADE,
      started_at INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('completed', 'timed_out', 'unavailable')),
      results TEXT NOT NULL
    );
    CREATE INDEX idx_practice_test_runs_attempt ON practice_test_runs(attempt_id, started_at);
    ALTER TABLE practice_attempts ADD COLUMN model_outcome TEXT
      CHECK (model_outcome IN ('solved', 'partial', 'not_yet'));
    ALTER TABLE practice_attempts ADD COLUMN test_run_id TEXT;
  `)
}

function writeProblemTests(db: DatabaseSync, problemId: string, tests: ProblemTests): void {
  db.prepare(
    'INSERT INTO practice_tests (problem_id, language, validated, cases) VALUES (?, ?, ?, ?)',
  ).run(problemId, tests.language, tests.validated ? 1 : 0, JSON.stringify(tests.cases))
}

function toRun(row: RunRow): TestRun {
  return {
    id: row.id,
    attemptId: row.attempt_id,
    startedAt: row.started_at,
    status: row.status,
    results: JSON.parse(row.results) as TestRun['results'],
  }
}

function createPracticeTestStore(db: DatabaseSync): PracticeTestStore {
  const read = (problemId: string): ProblemTests | undefined => {
    const row = db
      .prepare('SELECT language, validated, cases FROM practice_tests WHERE problem_id = ?')
      .get(problemId) as TestsRow | undefined
    if (row === undefined) return undefined
    return {
      language: row.language,
      validated: row.validated === 1,
      cases: JSON.parse(row.cases) as PracticeTestCase[],
    }
  }
  const runs = (attemptId: string): TestRun[] =>
    (
      db
        .prepare(
          `SELECT id, attempt_id, started_at, status, results FROM practice_test_runs
           WHERE attempt_id = ? ORDER BY started_at ASC, rowid ASC`,
        )
        .all(attemptId) as unknown as RunRow[]
    ).map(toRun)
  const latest = (attemptId: string) => latestRun(runs(attemptId), attemptId)

  return {
    read,
    markValidated: (problemId, cases) => {
      db.prepare('UPDATE practice_tests SET validated = 1, cases = ? WHERE problem_id = ?').run(
        JSON.stringify(cases),
        problemId,
      )
    },
    appendRun: (run) => {
      db.prepare(
        `INSERT INTO practice_test_runs (id, attempt_id, started_at, status, results)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(run.id, run.attemptId, run.startedAt, run.status, JSON.stringify(run.results))
    },
    runs,
    latest,
    view: (problemId, attemptId) => {
      const tests = read(problemId)
      if (tests === undefined) return undefined
      const run = attemptId === undefined ? undefined : latest(attemptId)
      return {
        language: tests.language,
        validated: tests.validated,
        visible: tests.cases
          .filter((test) => !test.hidden)
          .map(({ id, kind, stdin, expectedStdout, budgetMs }) => ({
            id,
            kind,
            stdin,
            expectedStdout,
            ...(budgetMs !== undefined ? { budgetMs } : {}),
          })),
        hiddenCount: tests.cases.filter((test) => test.hidden).length,
        ...(run !== undefined ? { latestRun: run } : {}),
      }
    },
    evidence: (problemId, attemptId) => {
      const tests = read(problemId)
      const run = latest(attemptId)
      if (tests === undefined || run === undefined) return undefined
      const passed = new Map(run.results.map((result) => [result.id, result.passed]))
      const hidden = run.results.filter((result) => result.hidden)
      return {
        status: run.status,
        visible: tests.cases
          .filter((test) => !test.hidden && passed.has(test.id))
          .map((test) => ({ ...test, passed: passed.get(test.id) === true })),
        hidden: {
          ...hiddenSummary(run),
          performanceFailed: hidden.filter((r) => r.kind === 'performance' && !r.passed).length,
        },
      }
    },
  }
}

function attemptVerdict(
  store: PracticeTestStore,
  attemptId: string,
  model: Partial<ModelVerdict>,
): AttemptVerdict | undefined {
  const run = store.latest(attemptId)
  if (model.outcome === undefined) {
    if (run === undefined) return undefined
    const verdict = combineVerdict(run, { outcome: 'solved' })
    return verdict.cap === undefined ? undefined : verdict
  }
  return combineVerdict(run, {
    outcome: model.outcome,
    ...(model.misconception !== undefined ? { misconception: model.misconception } : {}),
  })
}

export { attemptVerdict, createPracticeTestStore, migratePracticeTests, writeProblemTests }
export type { PracticeTestCase, PracticeTestStore, ProblemTests, TestRunEvidence }
