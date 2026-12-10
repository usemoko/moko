import { randomUUID } from 'node:crypto'

import type { PracticeProblem } from '@moko/agent-contract'
import { createLearningStore } from '@moko/learning'
import type { LearningStore, ProblemTests } from '@moko/learning'
import { testRunSection } from '@moko/learning/practice-test-prompt'
import { describe, expect, it } from 'vite-plus/test'

import { createAgentServices, createApp } from '../src/index'
import { createLearningRunState, toolsForMode } from '../src/routes/chat/learning-tools'
import { detectToolchains } from '../src/runner/code-runner'
import { validateProblemTests } from '../src/runner/practice-tests'
import type { PracticeRunner } from '../src/runner/practice-tests'
import { postJson } from './helpers'

const ATTRIBUTION = { provider: 'anthropic', account: 'a@example.com', model: 'claude-x' }
const DOUBLE = "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(Number(s)*2))"
const WRONG = "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(Number(s)+2))"

const TESTS: ProblemTests = {
  language: 'javascript',
  validated: false,
  cases: [
    { id: 't1', kind: 'correctness', hidden: false, stdin: '2', expectedStdout: '4' },
    { id: 't2', kind: 'correctness', hidden: true, stdin: '5', expectedStdout: '10' },
    { id: 't3', kind: 'correctness', hidden: true, stdin: '1', expectedStdout: 'WRONG' },
    { id: 't4', kind: 'performance', hidden: true, stdin: '7', expectedStdout: '14' },
  ],
}

async function nodeRunner(complete = true): Promise<PracticeRunner> {
  const toolchains = (await detectToolchains()).filter((t) => t.language === 'javascript')
  return {
    isComplete: () => complete,
    runnerSetup: () => ({ consented: complete, toolchains }),
  }
}

function seed(learning: LearningStore, tests: ProblemTests = TESTS) {
  const chatId = learning.createChat().id
  const problemId = randomUUID()
  expect(
    learning.commitTurn(chatId, 'Give me a problem', { ...ATTRIBUTION, text: 'Here.' }, [
      { kind: 'problem', id: problemId, statement: 'Double it', solution: DOUBLE, tests },
    ]),
  ).toBe(true)
  return { chatId, problemId }
}

function submit(learning: LearningStore, chatId: string, problemId: string, response: string) {
  const problem = learning.practiceAction(chatId, problemId, { action: 'submit', response })
  return problem!.attempt!.id
}

function feedback(
  learning: LearningStore,
  chatId: string,
  attemptId: string,
  assessment: { outcome: 'solved' | 'partial' | 'not_yet'; misconception?: string },
) {
  expect(
    learning.commitTurn(chatId, 'Feedback please', { ...ATTRIBUTION, text: 'ok' }, [
      { kind: 'feedback', attemptId, text: 'Feedback.', ...assessment },
    ]),
  ).toBe(true)
  return learning.readPractice(chatId)!.attempt!
}

describe('validateProblemTests (ADR 0010)', () => {
  it('drops tests the hidden solution fails and calibrates performance budgets', async () => {
    const steady = () => Promise.resolve([40, 42, 44])
    const validated = await validateProblemTests(await nodeRunner(), TESTS, DOUBLE, steady)
    expect(validated?.validated).toBe(true)
    expect(validated?.cases.map((t) => t.id)).toEqual(['t1', 't2', 't4'])
    expect(validated?.cases.find((t) => t.kind === 'performance')?.budgetMs).toBe(210)
  })

  it('drops performance tests whose baseline is too noisy', async () => {
    const noisy = () => Promise.resolve([40, 90, 44])
    const validated = await validateProblemTests(await nodeRunner(), TESTS, DOUBLE, noisy)
    expect(validated?.cases.map((t) => t.id)).toEqual(['t1', 't2'])
  })

  it('leaves tests unvalidated while setup is incomplete', async () => {
    expect(await validateProblemTests(await nodeRunner(false), TESTS, DOUBLE)).toBeUndefined()
  })
})

describe('propose_practice_problem with tests', () => {
  async function propose(params: Record<string, unknown>, runner?: PracticeRunner) {
    const state = createLearningRunState(
      'problem',
      undefined,
      undefined,
      undefined,
      false,
      false,
      false,
      runner,
    )
    const tool = toolsForMode(state)[0]!
    const result = await tool.execute('call', params)
    return { state, result }
  }

  it('records validated tests on the problem effect', async () => {
    const { state } = await propose(
      {
        statement: 'Read n and print 2n.',
        solution: DOUBLE,
        language: 'javascript',
        tests: [
          { stdin: '2', expectedStdout: '4' },
          { stdin: '3', expectedStdout: '7', hidden: true },
        ],
      },
      await nodeRunner(),
    )
    const effect = state.effects[0]
    expect(effect?.kind === 'problem' && effect.tests).toEqual({
      language: 'javascript',
      validated: true,
      cases: [{ id: 't1', kind: 'correctness', hidden: false, stdin: '2', expectedStdout: '4' }],
    })
  })

  it('rejects malformed tests and keeps problems without tests unchanged', async () => {
    const bad = await propose({ statement: 'S', solution: DOUBLE, language: 'cobol', tests: [] })
    expect(bad.result.content[0]).toMatchObject({ text: 'Invalid tool arguments.' })
    const plain = await propose({ statement: 'Explain closures.', solution: 'A closure is…' })
    const effect = plain.state.effects[0]
    expect(effect?.kind === 'problem' && effect.tests).toBeUndefined()
  })
})

describe('Test runs combine with model feedback', () => {
  it('caps the model outcome by the latest run and only lowers with a misconception', () => {
    const learning = createLearningStore(':memory:')
    const { chatId, problemId } = seed(learning)
    const attemptId = submit(learning, chatId, problemId, WRONG)
    const run = (passed: boolean[], startedAt: number) =>
      learning.tests.appendRun({
        id: randomUUID(),
        attemptId,
        startedAt,
        status: 'completed',
        results: passed.map((p, i) => ({
          id: `t${i}`,
          kind: 'correctness' as const,
          hidden: i > 0,
          passed: p,
        })),
      })
    run([true, true], 1)
    run([true, false], 2)
    const attempt = feedback(learning, chatId, attemptId, { outcome: 'solved' })
    expect(attempt.outcome).toBe('partial')
    expect(learning.scopeState(chatId).untagged[0]?.outcome).toBe('partial')
  })

  it('lets the model lower the cap only with a misconception', () => {
    const learning = createLearningStore(':memory:')
    const lower = (misconception?: string) => {
      const { chatId, problemId } = seed(learning)
      const attemptId = submit(learning, chatId, problemId, DOUBLE)
      learning.tests.appendRun({
        id: randomUUID(),
        attemptId,
        startedAt: 1,
        status: 'completed',
        results: [{ id: 't1', kind: 'correctness', hidden: false, passed: true }],
      })
      const outcome = feedback(learning, chatId, attemptId, {
        outcome: 'not_yet',
        ...(misconception !== undefined ? { misconception } : {}),
      }).outcome
      learning.practiceAction(chatId, problemId, { action: 'reveal' })
      return outcome
    }
    expect(lower()).toBe('solved')
    expect(lower('Hard-codes the sample output')).toBe('not_yet')
  })

  it('uses the model outcome alone after an unavailable run', () => {
    const learning = createLearningStore(':memory:')
    const { chatId, problemId } = seed(learning)
    const attemptId = submit(learning, chatId, problemId, DOUBLE)
    learning.tests.appendRun({
      id: randomUUID(),
      attemptId,
      startedAt: 1,
      status: 'unavailable',
      results: [],
    })
    expect(feedback(learning, chatId, attemptId, { outcome: 'partial' }).outcome).toBe('partial')
  })

  it('shows learners visible tests and hidden counts only', () => {
    const learning = createLearningStore(':memory:')
    const { chatId } = seed(learning)
    const tests = learning.readPractice(chatId)?.tests
    expect(tests).toMatchObject({ language: 'javascript', validated: false, hiddenCount: 3 })
    expect(JSON.stringify(tests)).not.toContain('WRONG')
  })
})

describe('POST /chats/:chatId/practice/:problemId/test-runs', () => {
  async function harness(complete: boolean) {
    const learning = createLearningStore(':memory:')
    const toolchains = (await detectToolchains()).filter((t) => t.language === 'javascript')
    const services = createAgentServices({
      learningStore: learning,
      detectToolchains: async () => toolchains,
    })
    if (complete) {
      await services.execution.detect()
      services.execution.setConsent(true)
    }
    return { app: createApp(services), learning, services }
  }

  it('records an unavailable run while setup is incomplete, then re-runs after setup', async () => {
    const { app, learning, services } = await harness(false)
    const correctnessOnly = { ...TESTS, cases: TESTS.cases.filter((t) => t.kind === 'correctness') }
    const { chatId, problemId } = seed(learning, correctnessOnly)
    submit(learning, chatId, problemId, WRONG)
    const path = `/chats/${chatId}/practice/${problemId}/test-runs`

    const gated = await postJson(app, path, {})
    expect(gated.status).toBe(200)
    expect(await gated.json()).toMatchObject({
      setupComplete: false,
      run: { status: 'unavailable' },
    })

    await services.execution.detect()
    services.execution.setConsent(true)
    const ran = await postJson(app, path, {})
    const body = (await ran.json()) as { run: { status: string; results: { passed: boolean }[] } }
    expect(body.run.status).toBe('completed')
    expect(body.run.results.map((r) => r.passed)).toEqual([true, false])

    const problem = learning.readPractice(chatId) as PracticeProblem
    expect(problem.tests?.validated).toBe(true)
    expect(problem.tests?.hiddenCount).toBe(1)
    expect(problem.tests?.latestRun?.status).toBe('completed')
    expect(learning.tests.runs(problem.attempt!.id)).toHaveLength(2)
  })

  it('requires a submitted attempt on an executable problem', async () => {
    const { app, learning } = await harness(true)
    const { chatId, problemId } = seed(learning)
    const path = `/chats/${chatId}/practice/${problemId}/test-runs`
    expect((await postJson(app, path, {})).status).toBe(409)
    expect(
      (await postJson(app, `/chats/${chatId}/practice/${randomUUID()}/test-runs`, {})).status,
    ).toBe(404)
  })
})

describe('feedback prompt evidence', () => {
  it('shows visible test details and hidden pass counts, never hidden contents', () => {
    const learning = createLearningStore(':memory:')
    const { chatId, problemId } = seed(learning)
    const attemptId = submit(learning, chatId, problemId, WRONG)
    learning.tests.appendRun({
      id: randomUUID(),
      attemptId,
      startedAt: 1,
      status: 'completed',
      results: [
        { id: 't1', kind: 'correctness', hidden: false, passed: false },
        { id: 't2', kind: 'correctness', hidden: true, passed: true },
        { id: 't4', kind: 'performance', hidden: true, passed: false },
      ],
    })
    const evidence = learning.tests.evidence(problemId, attemptId)!
    const text = testRunSection(evidence)
    expect(text).toContain('Visible correctness test t1: FAILED')
    expect(text).toContain('Hidden tests: 1 of 2 passed (1 failed performance)')
    expect(text).not.toContain('10')
    expect(text).not.toContain('14')
  })
})
