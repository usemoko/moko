import { tmpdir } from 'node:os'

import {
  combineVerdict,
  hiddenSummary,
  latestRun,
  performanceBudgetMs,
} from '@moko/learning/test-verdict'
import type { TestCaseResult, TestRun } from '@moko/learning/test-verdict'
import { describe, expect, it } from 'vite-plus/test'

import {
  detectToolchains,
  MAX_OUTPUT_CHARS,
  runProcess,
  runSource,
  runTests,
} from '../src/runner/code-runner'

function run(results: Partial<TestCaseResult>[], status: TestRun['status'] = 'completed'): TestRun {
  return {
    id: 'r1',
    attemptId: 'a1',
    startedAt: 1,
    status,
    results: results.map((r, i) => ({
      id: `t${i}`,
      kind: 'correctness',
      hidden: false,
      passed: true,
      ...r,
    })),
  }
}

describe('combineVerdict (ADR 0010)', () => {
  it('caps a generous model at the test result', () => {
    const v = combineVerdict(run([{ passed: true }, { passed: false }]), { outcome: 'solved' })
    expect(v.outcome).toBe('partial')
  })

  it('lets the model lower only with a misconception', () => {
    const all = run([{ passed: true }])
    expect(combineVerdict(all, { outcome: 'not_yet' }).outcome).toBe('solved')
    const v = combineVerdict(all, { outcome: 'not_yet', misconception: 'hard-codes answers' })
    expect(v).toMatchObject({ outcome: 'not_yet', lowered: true })
  })

  it('falls back to the model when the run is unavailable', () => {
    const v = combineVerdict(run([], 'unavailable'), { outcome: 'partial' })
    expect(v).toMatchObject({ outcome: 'partial', source: 'model_only' })
  })

  it('caps a timeout at partial but never below', () => {
    expect(
      combineVerdict(run([{ passed: false }], 'timed_out'), { outcome: 'solved' }).outcome,
    ).toBe('partial')
  })

  it('caps failed performance tests at partial', () => {
    const r = run([{ passed: true }, { kind: 'performance', passed: false }])
    expect(combineVerdict(r, { outcome: 'solved' }).outcome).toBe('partial')
  })

  it('uses the latest run and summarizes hidden tests by count', () => {
    const older = { ...run([{ passed: false }]), id: 'old', startedAt: 1 }
    const newer = { ...run([{ passed: true, hidden: true }]), id: 'new', startedAt: 2 }
    expect(latestRun([newer, older], 'a1')?.id).toBe('new')
    expect(hiddenSummary(newer)).toEqual({ passed: 1, total: 1 })
  })
})

describe('performanceBudgetMs', () => {
  it('is a multiple of the median baseline', () => {
    expect(performanceBudgetMs([10, 11, 12])).toBe(55)
  })
  it('drops noisy or short baselines', () => {
    expect(performanceBudgetMs([10, 40, 12])).toBeUndefined()
    expect(performanceBudgetMs([10])).toBeUndefined()
  })
})

describe('runTests', () => {
  it('is unavailable without consent', async () => {
    const r = await runTests({
      setup: { consented: false, toolchains: [] },
      language: 'javascript',
      source: '',
      tests: [],
      attemptId: 'a',
      runId: 'r',
    })
    expect(r.status).toBe('unavailable')
  })

  it('runs stdin/stdout tests with the local node', async () => {
    const toolchains = (await detectToolchains()).filter((t) => t.language === 'javascript')
    const r = await runTests({
      setup: { consented: true, toolchains },
      language: 'javascript',
      source: "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(Number(s)*2))",
      tests: [
        { id: 'a', kind: 'correctness', hidden: false, stdin: '2', expectedStdout: '4' },
        { id: 'b', kind: 'correctness', hidden: true, stdin: '3', expectedStdout: '7' },
      ],
      attemptId: 'a',
      runId: 'r',
    })
    expect(r.status).toBe('completed')
    expect(r.results.map((x) => x.passed)).toEqual([true, false])
  })
})

describe('runProcess', () => {
  it('caps captured output and stops a runaway writer', async () => {
    const result = await runProcess(
      'node',
      ['-e', "for(;;)process.stdout.write('x'.repeat(1e4))"],
      {
        cwd: '.',
        stdin: '',
        timeoutMs: 10_000,
      },
    )
    expect(result.timedOut).toBe(false)
    expect(result.stdout.length + result.stderr.length).toBeLessThanOrEqual(MAX_OUTPUT_CHARS)
  })
})

describe('run environment', () => {
  it('passes no secrets from the sidecar environment', async () => {
    process.env.MOKO_TEST_SECRET = 'leak'
    const result = await runProcess(
      'node',
      ['-e', 'console.log(process.env.MOKO_TEST_SECRET ?? "none", process.env.HOME)'],
      { cwd: tmpdir(), stdin: '', timeoutMs: 10_000 },
    )
    delete process.env.MOKO_TEST_SECRET
    expect(result.stdout.trim()).toBe(`none ${tmpdir()}`)
  })
})

describe('python runs', () => {
  it('runs the learner file as main and stops runaway memory', async () => {
    const toolchains = (await detectToolchains()).filter((t) => t.language === 'python')
    if (toolchains.length === 0) return
    const setup = { consented: true, toolchains }
    const ok = await runSource({
      setup,
      language: 'python',
      source: 'import sys\nprint(__name__, sys.argv[0])\nprint(1 / 0)',
    })
    expect(ok?.stdout.trim()).toBe('__main__ main.py')
    expect(ok?.stderr.trim().split('\n').at(-1)).toBe('ZeroDivisionError: division by zero')
    const hog = await runSource({
      setup,
      language: 'python',
      source: 'x = bytearray(2 * 1024 ** 3)',
    })
    expect(hog?.code).not.toBe(0)
    expect(hog?.stderr).toContain('MemoryError')
  })
})
