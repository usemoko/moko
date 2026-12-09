import type { ToolchainLanguage } from '@moko/agent-contract/execution-setup'
import type { PracticeTestCase, ProblemTests } from '@moko/learning'

import { validateProblemTests } from '../../runner/practice-tests.js'
import type { PracticeRunner } from '../../runner/practice-tests.js'

const MAX_TESTS = 20
const MAX_STDIO_CHARS = 200_000

const TEST_PROPERTIES = {
  language: { type: 'string', enum: ['python', 'javascript'] },
  tests: {
    type: 'array',
    description:
      'stdin/stdout tests for a coding problem. hidden tests are never shown to the learner. kind performance only when the goal includes efficiency (use a large input).',
    items: {
      type: 'object',
      properties: {
        stdin: { type: 'string' },
        expectedStdout: { type: 'string' },
        hidden: { type: 'boolean' },
        kind: { type: 'string', enum: ['correctness', 'performance'] },
      },
      required: ['stdin', 'expectedStdout'],
    },
  },
} as const

function field(entry: object, key: string): unknown {
  return (entry as Record<string, unknown>)[key]
}

function isLanguage(value: unknown): value is ToolchainLanguage {
  return value === 'python' || value === 'javascript'
}

function readCase(entry: unknown, index: number): PracticeTestCase | undefined {
  if (entry === null || typeof entry !== 'object') return undefined
  const stdin = field(entry, 'stdin')
  const expectedStdout = field(entry, 'expectedStdout')
  const hidden = field(entry, 'hidden') ?? false
  const kind = field(entry, 'kind') ?? 'correctness'
  if (
    typeof stdin !== 'string' ||
    typeof expectedStdout !== 'string' ||
    stdin.length + expectedStdout.length > MAX_STDIO_CHARS ||
    typeof hidden !== 'boolean' ||
    (kind !== 'correctness' && kind !== 'performance')
  ) {
    return undefined
  }
  return { id: `t${index + 1}`, kind, hidden, stdin, expectedStdout }
}

function readProposedTests(language: unknown, tests: unknown): ProblemTests | null | undefined {
  if ((language === undefined || language === null) && (tests === undefined || tests === null)) {
    return null
  }
  if (!isLanguage(language) || !Array.isArray(tests) || tests.length > MAX_TESTS) return undefined
  const cases: PracticeTestCase[] = []
  for (const [index, entry] of tests.entries()) {
    const test = readCase(entry, index)
    if (test === undefined) return undefined
    cases.push(test)
  }
  return cases.some((test) => test.kind === 'correctness')
    ? { language, validated: false, cases }
    : undefined
}

async function prepareProposedTests(
  runner: PracticeRunner | undefined,
  tests: ProblemTests,
  solution: string,
): Promise<ProblemTests | undefined> {
  if (runner === undefined) return tests
  const validated = await validateProblemTests(runner, tests, solution)
  if (validated === undefined) return tests
  return validated.cases.some((test) => test.kind === 'correctness') ? validated : undefined
}

export { prepareProposedTests, readProposedTests, TEST_PROPERTIES }
