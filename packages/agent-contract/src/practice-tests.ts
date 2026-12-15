import { type } from 'arktype'

import { ToolchainLanguage } from './execution-setup.js'
import { lazy } from './lazy.js'

const TestKind = lazy(() => type("'correctness' | 'performance'"))
type TestKind = typeof TestKind.infer

const TestRunStatus = lazy(() => type("'completed' | 'timed_out' | 'unavailable'"))
type TestRunStatus = typeof TestRunStatus.infer

const VisiblePracticeTest = lazy(() =>
  type({
    '+': 'reject',
    id: 'string > 0',
    kind: TestKind,
    stdin: 'string',
    expectedStdout: 'string',
    'budgetMs?': 'number.integer > 0',
  }),
)
type VisiblePracticeTest = typeof VisiblePracticeTest.infer

const PracticeTestResult = lazy(() =>
  type({
    '+': 'reject',
    id: 'string > 0',
    kind: TestKind,
    hidden: 'boolean',
    passed: 'boolean',
  }),
)
type PracticeTestResult = typeof PracticeTestResult.infer

const PracticeTestRun = lazy(() =>
  type({
    '+': 'reject',
    id: 'string > 0',
    attemptId: 'string > 0',
    startedAt: 'number.integer >= 0',
    status: TestRunStatus,
    results: PracticeTestResult.array(),
  }),
)
type PracticeTestRun = typeof PracticeTestRun.infer

const PracticeTests = lazy(() =>
  type({
    '+': 'reject',
    language: ToolchainLanguage,
    validated: 'boolean',
    visible: VisiblePracticeTest.array(),
    hiddenCount: 'number.integer >= 0',
    'latestRun?': PracticeTestRun,
  }),
)
type PracticeTests = typeof PracticeTests.infer

const PracticeTestRunResponse = lazy(() =>
  type({
    '+': 'reject',
    run: PracticeTestRun,
    setupComplete: 'boolean',
  }),
)
type PracticeTestRunResponse = typeof PracticeTestRunResponse.infer

export {
  PracticeTestResult,
  PracticeTestRun,
  PracticeTestRunResponse,
  PracticeTests,
  TestKind,
  TestRunStatus,
  VisiblePracticeTest,
}
