import type { PracticeProblem } from '@moko/agent-contract'
import { useCallback, useState } from 'react'

import { getPractice } from '../../lib/chat'
import { runPracticeTests } from '../../lib/practice-tests'
import type { PracticeTestControls } from '../practice-focus'

interface Options {
  chatId: string | undefined
  problem: PracticeProblem | null
  setProblem: (problem: PracticeProblem | null) => void
  onError: (message: string) => void
  onSetup: () => void
  onFeedback: (problemId: string) => void
}

export function usePracticeTestRuns(options: Options) {
  const { chatId, setProblem, onError } = options
  const [running, setRunning] = useState(false)
  const [setupComplete, setSetupComplete] = useState(false)

  const run = useCallback(
    async (problemId: string): Promise<void> => {
      if (chatId === undefined) return
      setRunning(true)
      try {
        const result = await runPracticeTests(chatId, problemId)
        setSetupComplete(result.setupComplete)
        setProblem(await getPractice(chatId))
      } catch (caught) {
        onError(caught instanceof Error ? caught.message : String(caught))
      } finally {
        setRunning(false)
      }
    },
    [chatId, setProblem, onError],
  )

  const problemId = options.problem?.id
  const controls: PracticeTestControls | undefined =
    problemId === undefined
      ? undefined
      : {
          running,
          setupComplete,
          onRun: () => void run(problemId),
          onSetup: options.onSetup,
          onFeedback: () => options.onFeedback(problemId),
        }
  return { run, controls }
}
