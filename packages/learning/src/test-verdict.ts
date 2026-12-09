import type { AttemptOutcome } from '@moko/agent-contract'

export type TestKind = 'correctness' | 'performance'

export interface TestCaseResult {
  id: string
  kind: TestKind
  hidden: boolean
  passed: boolean
}

export type TestRunStatus = 'completed' | 'timed_out' | 'unavailable'

export interface TestRun {
  id: string
  attemptId: string
  startedAt: number
  status: TestRunStatus
  results: TestCaseResult[]
}

export interface ModelVerdict {
  outcome: AttemptOutcome
  misconception?: string
}

export interface AttemptVerdict {
  outcome: AttemptOutcome
  cap: AttemptOutcome | undefined
  source: 'tests_and_model' | 'model_only'
  testRunId: string | undefined
  lowered: boolean
}

const RANK: Record<AttemptOutcome, number> = { not_yet: 0, partial: 1, solved: 2 }

function lower(a: AttemptOutcome, b: AttemptOutcome): AttemptOutcome {
  return RANK[a] <= RANK[b] ? a : b
}

export function latestRun(runs: readonly TestRun[], attemptId: string): TestRun | undefined {
  let latest: TestRun | undefined
  for (const run of runs) {
    if (run.attemptId !== attemptId) continue
    if (latest === undefined || run.startedAt >= latest.startedAt) latest = run
  }
  return latest
}

export function testCap(run: TestRun): AttemptOutcome | undefined {
  if (run.status === 'unavailable') return undefined
  const correctness = run.results.filter((r) => r.kind === 'correctness')
  const performance = run.results.filter((r) => r.kind === 'performance')
  if (correctness.length === 0) return undefined
  const passed = correctness.filter((r) => r.passed).length
  let cap: AttemptOutcome =
    passed === correctness.length ? 'solved' : passed > 0 ? 'partial' : 'not_yet'
  if (run.status === 'timed_out') cap = cap === 'not_yet' ? 'partial' : lower(cap, 'partial')
  if (performance.some((r) => !r.passed)) cap = lower(cap, 'partial')
  return cap
}

export function combineVerdict(run: TestRun | undefined, model: ModelVerdict): AttemptVerdict {
  const cap = run === undefined ? undefined : testCap(run)
  if (cap === undefined) {
    return {
      outcome: model.outcome,
      cap: undefined,
      source: 'model_only',
      testRunId: run?.id,
      lowered: false,
    }
  }
  const wantsLower = RANK[model.outcome] < RANK[cap]
  const lowered = wantsLower && model.misconception !== undefined
  return {
    outcome: lowered ? model.outcome : cap,
    cap,
    source: 'tests_and_model',
    testRunId: run?.id,
    lowered,
  }
}

export function hiddenSummary(run: TestRun): { passed: number; total: number } {
  const hidden = run.results.filter((r) => r.hidden)
  return { passed: hidden.filter((r) => r.passed).length, total: hidden.length }
}

export const PERFORMANCE_BUDGET_MULTIPLE = 5
export const MAX_BASELINE_SPREAD = 0.5

export function performanceBudgetMs(baselineSamplesMs: readonly number[]): number | undefined {
  const samples = baselineSamplesMs.filter((ms) => Number.isFinite(ms) && ms > 0)
  if (samples.length < 3) return undefined
  const sorted = [...samples].sort((a, b) => a - b)
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0
  const spread = ((sorted.at(-1) ?? 0) - (sorted[0] ?? 0)) / median
  if (spread > MAX_BASELINE_SPREAD) return undefined
  return Math.ceil(median * PERFORMANCE_BUDGET_MULTIPLE)
}
