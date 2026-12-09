import type { TestRunEvidence } from './practice-tests.js'

const STDIO_CAP = 400

function clip(text: string): string {
  return text.length > STDIO_CAP ? `${text.slice(0, STDIO_CAP)}… (${text.length} chars)` : text
}

function testRunSection(evidence: TestRunEvidence): string {
  if (evidence.status === 'unavailable') {
    return 'Test run: unavailable (a setup problem on the learner side, not a failure). Judge the attempt on its own.'
  }
  const lines = [
    `Test run (${evidence.status === 'timed_out' ? 'timed out' : 'completed'}). The tests cap the outcome; you may only lower it, and only with a misconception note.`,
  ]
  for (const test of evidence.visible) {
    const budget = test.budgetMs !== undefined ? `, budget ${test.budgetMs} ms` : ''
    lines.push(
      `- Visible ${test.kind} test ${test.id}: ${test.passed ? 'PASSED' : 'FAILED'}${budget}`,
      `  stdin (${test.stdin.length} chars): ${clip(test.stdin)}`,
      `  expected stdout: ${clip(test.expectedStdout)}`,
    )
  }
  const { hidden } = evidence
  if (hidden.total > 0) {
    lines.push(
      `Hidden tests: ${hidden.passed} of ${hidden.total} passed${hidden.performanceFailed > 0 ? ` (${hidden.performanceFailed} failed performance)` : ''}. Their contents are withheld; a hint must not reveal any hidden input or output.`,
    )
  }
  lines.push(
    'Address every failing visible test and never say a failing test passed. For a failed performance test, name the input size involved.',
  )
  return lines.join('\n')
}

export { testRunSection }
