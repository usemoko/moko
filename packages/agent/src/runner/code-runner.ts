import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { TestCaseResult, TestKind, TestRun } from '@moko/learning/test-verdict'

export interface Toolchain {
  language: 'python' | 'javascript'
  command: string
  args: string[]
  fileName: string
}

const CANDIDATES: Toolchain[] = [
  { language: 'python', command: 'python3', args: ['-I'], fileName: 'main.py' },
  { language: 'javascript', command: 'node', args: [], fileName: 'main.js' },
]

export const MAX_OUTPUT_CHARS = 64_000

export const MEMORY_LIMIT_MB = 512

const PASSED_THROUGH = ['PATH', 'LANG', 'LC_ALL', 'SystemRoot', 'ComSpec', 'PATHEXT', 'WINDIR']

export function runEnvironment(cwd: string): NodeJS.ProcessEnv {
  const kept = Object.fromEntries(
    PASSED_THROUGH.flatMap((name) => {
      const value = process.env[name]
      return value === undefined ? [] : [[name, value]]
    }),
  )
  return {
    ...kept,
    HOME: cwd,
    USERPROFILE: cwd,
    TMPDIR: cwd,
    TEMP: cwd,
    TMP: cwd,
    PYTHONIOENCODING: 'utf-8',
    NODE_OPTIONS: `--max-old-space-size=${MEMORY_LIMIT_MB}`,
  }
}

export interface ProcessResult {
  code: number | null
  stdout: string
  stderr: string
  timedOut: boolean
  spawnFailed: boolean
  elapsedMs: number
}

export async function runProcess(
  command: string,
  args: string[],
  options: { cwd: string; stdin: string; timeoutMs: number },
): Promise<ProcessResult> {
  const started = performance.now()
  let stdout = ''
  let stderr = ''
  let timedOut = false
  let spawnFailed = false
  const child = spawn(command, args, {
    cwd: options.cwd,
    stdio: 'pipe',
    env: runEnvironment(options.cwd),
  })
  const timer = setTimeout(() => {
    timedOut = true
    child.kill('SIGKILL')
  }, options.timeoutMs)
  const capture = (append: (text: string) => void) => (chunk: Buffer) => {
    if (stdout.length + stderr.length >= MAX_OUTPUT_CHARS) {
      child.kill('SIGKILL')
      return
    }
    append(chunk.toString().slice(0, MAX_OUTPUT_CHARS - stdout.length - stderr.length))
  }
  child.stdout.on(
    'data',
    capture((text) => {
      stdout += text
    }),
  )
  child.stderr.on(
    'data',
    capture((text) => {
      stderr += text
    }),
  )
  child.on('error', () => {
    spawnFailed = true
  })
  child.stdin.on('error', () => {})
  child.stdin.end(options.stdin)
  const [code] = (await once(child, 'close')) as [number | null]
  clearTimeout(timer)
  return { code, stdout, stderr, timedOut, spawnFailed, elapsedMs: performance.now() - started }
}

export async function detectToolchains(): Promise<Toolchain[]> {
  const checks = await Promise.all(
    CANDIDATES.map((candidate) =>
      runProcess(candidate.command, ['--version'], { cwd: tmpdir(), stdin: '', timeoutMs: 5000 }),
    ),
  )
  return CANDIDATES.filter((_, i) => {
    const result = checks[i]
    return result !== undefined && !result.spawnFailed && result.code === 0
  })
}

function inSequence<T, R>(items: readonly T[], step: (item: T) => Promise<R>): Promise<R[]> {
  return items.reduce<Promise<R[]>>(
    async (done, item) => [...(await done), await step(item)],
    Promise.resolve([]),
  )
}

export interface IoTestCase {
  id: string
  kind: TestKind
  hidden: boolean
  stdin: string
  expectedStdout: string
  budgetMs?: number
}

export interface RunnerSetup {
  consented: boolean
  toolchains: readonly Toolchain[]
}

const DEFAULT_TIMEOUT_MS = 10_000

function normalizeOutput(text: string): string {
  return text.replaceAll('\r\n', '\n').trimEnd()
}

interface Learner {
  setup: RunnerSetup
  language: Toolchain['language']
}

function usableToolchain(input: Learner): Toolchain | undefined {
  if (!input.setup.consented) {
    return undefined
  }
  return input.setup.toolchains.find((t) => t.language === input.language)
}

const PYTHON_LAUNCHER = 'moko_launch.py'

function pythonLauncher(fileName: string): string {
  const bytes = MEMORY_LIMIT_MB * 1024 * 1024
  return [
    'import runpy, sys',
    'try:',
    '    import resource',
    `    resource.setrlimit(resource.RLIMIT_AS, (${bytes}, ${bytes}))`,
    'except (ImportError, ValueError, OSError):',
    '    pass',
    `sys.argv = [${JSON.stringify(fileName)}]`,
    `runpy.run_path(${JSON.stringify(fileName)}, run_name='__main__')`,
    '',
  ].join('\n')
}

async function withSource<R>(
  toolchain: Toolchain,
  source: string,
  run: (exec: (stdin: string, timeoutMs: number) => Promise<ProcessResult>) => Promise<R>,
): Promise<R> {
  const dir = await mkdtemp(join(tmpdir(), 'moko-run-'))
  try {
    await writeFile(join(dir, toolchain.fileName), source)
    const python = toolchain.language === 'python'
    if (python) await writeFile(join(dir, PYTHON_LAUNCHER), pythonLauncher(toolchain.fileName))
    const entry = python ? PYTHON_LAUNCHER : toolchain.fileName
    return await run((stdin, timeoutMs) =>
      runProcess(toolchain.command, [...toolchain.args, entry], {
        cwd: dir,
        stdin,
        timeoutMs,
      }),
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

function scoreTest(test: IoTestCase, result: ProcessResult): TestCaseResult {
  const outputOk =
    !result.timedOut &&
    result.code === 0 &&
    normalizeOutput(result.stdout) === normalizeOutput(test.expectedStdout)
  const inBudget = test.budgetMs === undefined || result.elapsedMs <= test.budgetMs
  return {
    id: test.id,
    kind: test.kind,
    hidden: test.hidden,
    passed: test.kind === 'performance' ? outputOk && inBudget : outputOk,
  }
}

export async function runTests(
  input: Learner & {
    source: string
    tests: readonly IoTestCase[]
    attemptId: string
    runId: string
    timeoutMs?: number
  },
): Promise<TestRun> {
  const base = { id: input.runId, attemptId: input.attemptId, startedAt: Date.now() }
  const unavailable: TestRun = { ...base, status: 'unavailable', results: [] }
  const toolchain = usableToolchain(input)
  if (toolchain === undefined) {
    return unavailable
  }
  const runs = await withSource(toolchain, input.source, (exec) =>
    inSequence(input.tests, async (test) => {
      const timeoutMs = Math.max(input.timeoutMs ?? DEFAULT_TIMEOUT_MS, test.budgetMs ?? 0)
      return { test, result: await exec(test.stdin, timeoutMs) }
    }),
  )
  if (runs.some(({ result }) => result.spawnFailed)) {
    return unavailable
  }
  const timedOut = runs.some(({ test, result }) => result.timedOut && test.kind === 'correctness')
  return {
    ...base,
    status: timedOut ? 'timed_out' : 'completed',
    results: runs.map(({ test, result }) => scoreTest(test, result)),
  }
}

export async function timeBaseline(
  input: Learner & { solution: string; stdin: string; samples?: number },
): Promise<number[]> {
  const toolchain = usableToolchain(input)
  if (toolchain === undefined) {
    return []
  }
  const samples = Array.from({ length: input.samples ?? 5 }, (_, i) => i)
  const results = await withSource(toolchain, input.solution, (exec) =>
    inSequence(samples, () => exec(input.stdin, DEFAULT_TIMEOUT_MS)),
  )
  if (results.some((r) => r.spawnFailed || r.timedOut || r.code !== 0)) {
    return []
  }
  return results.map((r) => r.elapsedMs)
}

export async function runSource(
  input: Learner & { source: string; stdin?: string; timeoutMs?: number },
): Promise<ProcessResult | undefined> {
  const toolchain = usableToolchain(input)
  if (toolchain === undefined) {
    return undefined
  }
  return withSource(toolchain, input.source, (exec) =>
    exec(input.stdin ?? '', input.timeoutMs ?? DEFAULT_TIMEOUT_MS),
  )
}
