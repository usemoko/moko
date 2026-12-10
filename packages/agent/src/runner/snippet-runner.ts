import type { ToolchainLanguage } from '@moko/agent-contract/execution-setup'
import { SNIPPET_TIME_LIMIT_SECONDS } from '@moko/agent-contract/prediction-checks'
import type { PredictionRun } from '@moko/agent-contract/prediction-checks'

import { runSource } from './code-runner.js'
import type { ProcessResult } from './code-runner.js'
import type { PracticeRunner } from './practice-tests.js'
import { snippetRefusal } from './snippet-guard.js'

const OUTPUT_LIMIT = 4000
const SNIPPET_TIMEOUT_MS = SNIPPET_TIME_LIMIT_SECONDS * 1000

const ERROR_LINE = /^[\w.]*(?:Error|Exception)\b/u

function errorLine(text: string): string | undefined {
  const lines = text
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0)
  return lines.findLast((line) => ERROR_LINE.test(line)) ?? lines.at(-1)
}

function visibleOutput(result: ProcessResult): string {
  const error = result.code === 0 ? undefined : errorLine(result.stderr)
  const output = error === undefined ? result.stdout : `${result.stdout}${error}\n`
  return output.slice(0, OUTPUT_LIMIT)
}

function unavailable(): PredictionRun {
  return { status: 'unavailable', output: '', exitCode: null, ranAt: Date.now() }
}

async function runSnippet(
  runner: PracticeRunner,
  snippet: { language: ToolchainLanguage; code: string },
): Promise<PredictionRun> {
  if (!runner.isComplete() || snippetRefusal(snippet) !== undefined) return unavailable()
  const result = await runSource({
    setup: runner.runnerSetup(),
    language: snippet.language,
    source: snippet.code,
    timeoutMs: SNIPPET_TIMEOUT_MS,
  })
  if (result === undefined || result.spawnFailed) return unavailable()
  return {
    status: result.timedOut ? 'timed_out' : 'completed',
    output: result.timedOut ? result.stdout.slice(0, OUTPUT_LIMIT) : visibleOutput(result),
    exitCode: result.code,
    ranAt: Date.now(),
  }
}

export { runSnippet }
