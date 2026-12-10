import { randomUUID } from 'node:crypto'

import type { PracticeTestCase, ProblemTests } from '@moko/learning'
import { performanceBudgetMs } from '@moko/learning/test-verdict'
import type { TestRun } from '@moko/learning/test-verdict'

import { runTests, timeBaseline } from './code-runner.js'
import type { RunnerSetup } from './code-runner.js'

interface PracticeRunner {
  isComplete: () => boolean
  runnerSetup: () => RunnerSetup
}

async function validateProblemTests(
  runner: PracticeRunner,
  tests: ProblemTests,
  solution: string,
  sampleBaseline: typeof timeBaseline = timeBaseline,
): Promise<ProblemTests | undefined> {
  if (!runner.isComplete()) return undefined
  const setup = runner.runnerSetup()
  const unbudgeted = tests.cases.map(({ budgetMs: _budget, ...test }) => test)
  const run = await runTests({
    setup,
    language: tests.language,
    source: solution,
    tests: unbudgeted,
    attemptId: 'validation',
    runId: randomUUID(),
  })
  if (run.status === 'unavailable') return undefined
  const passed = new Set(run.results.filter((r) => r.passed).map((r) => r.id))
  const cases: PracticeTestCase[] = []
  for (const test of unbudgeted) {
    if (!passed.has(test.id)) continue
    if (test.kind === 'correctness') {
      cases.push(test)
      continue
    }
    const samples = await sampleBaseline({
      setup,
      language: tests.language,
      solution,
      stdin: test.stdin,
    })
    const budgetMs = performanceBudgetMs(samples)
    if (budgetMs !== undefined) cases.push({ ...test, budgetMs })
  }
  return { language: tests.language, validated: true, cases }
}

async function runAttemptTests(
  runner: PracticeRunner,
  tests: ProblemTests,
  input: { attemptId: string; source: string },
): Promise<TestRun> {
  const runId = randomUUID()
  if (!runner.isComplete() || !tests.validated) {
    return {
      id: runId,
      attemptId: input.attemptId,
      startedAt: Date.now(),
      status: 'unavailable',
      results: [],
    }
  }
  return runTests({
    setup: runner.runnerSetup(),
    language: tests.language,
    source: input.source,
    tests: tests.cases,
    attemptId: input.attemptId,
    runId,
  })
}

export { runAttemptTests, validateProblemTests }
export type { PracticeRunner }
