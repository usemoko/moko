import { arktypeValidator } from '@hono/arktype-validator'
import { PracticeParams } from '@moko/agent-contract'
import { PracticeTestRunResponse } from '@moko/agent-contract/practice-tests'
import type { LearningStore, ProblemTests } from '@moko/learning'

import { runAttemptTests, validateProblemTests } from '../runner/practice-tests.js'
import type { PracticeRunner } from '../runner/practice-tests.js'
import { checked, factory, failOnInvalid } from './shared.js'

function createPracticeTestHandlers(learning: LearningStore, runner: PracticeRunner) {
  const running = new Set<string>()

  async function validatedTests(
    problemId: string,
    tests: ProblemTests,
    solution: string,
  ): Promise<ProblemTests> {
    if (tests.validated) return tests
    const validated = await validateProblemTests(runner, tests, solution)
    if (validated === undefined) return tests
    learning.tests.markValidated(problemId, validated.cases)
    return validated
  }

  return {
    run: factory.createHandlers(
      arktypeValidator('param', PracticeParams, failOnInvalid),
      async (c) => {
        const { chatId, problemId } = c.req.valid('param')
        const problem = learning.readPracticeById(chatId, problemId)
        const tests = learning.tests.read(problemId)
        if (problem === null || tests === undefined) {
          return c.json({ error: `no executable practice problem: ${problemId}` }, 404)
        }
        const attempt = problem.attempt
        if (problem.status !== 'submitted' || attempt === undefined) {
          return c.json({ error: 'submit an attempt before running tests' }, 409)
        }
        if (attempt.feedback !== undefined) {
          return c.json({ error: 'feedback was already given for this attempt' }, 409)
        }
        if (running.has(attempt.id)) {
          return c.json({ error: 'tests are already running for this attempt' }, 409)
        }
        running.add(attempt.id)
        try {
          const ready = await validatedTests(
            problemId,
            tests,
            learning.practiceSolution(problem.chatId, problem.id) ?? '',
          )
          const run = await runAttemptTests(runner, ready, {
            attemptId: attempt.id,
            source: attempt.response,
          })
          learning.tests.appendRun(run)
          return c.json(
            checked(PracticeTestRunResponse, { run, setupComplete: runner.isComplete() }),
            200,
          )
        } finally {
          running.delete(attempt.id)
        }
      },
    ),
  }
}

export { createPracticeTestHandlers }
