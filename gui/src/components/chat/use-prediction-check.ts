import type {
  PredictionCheck,
  PredictionCheckResponse,
} from '@moko/agent-contract/prediction-checks'
import { useCallback, useEffect, useState } from 'react'

import { getPredictionCheck, rerunPrediction, submitPrediction } from '../../lib/prediction-checks'
import { useWorkspace } from '../../lib/workspace'

export interface PredictionCheckControls {
  check: PredictionCheck
  setupComplete: boolean
  running: boolean
  error: string | undefined
  onPredict: (prediction: string) => void
  onRerun: () => void
}

function errorMessage(caught: unknown): string {
  return caught instanceof Error ? caught.message : String(caught)
}

export function usePredictionCheck(
  chatId: string | undefined,
  streaming: boolean,
): PredictionCheckControls | undefined {
  const [state, setState] = useState<PredictionCheckResponse>()
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string>()
  const [shownId, setShownId] = useState<number>()
  const { reload } = useWorkspace()

  useEffect(() => {
    if (streaming) setShownId(undefined)
    if (chatId === undefined || streaming) return
    let cancelled = false
    getPredictionCheck(chatId)
      .then((next) => {
        if (!cancelled) setState(next)
      })
      .catch(() => {
        if (!cancelled) setState(undefined)
      })
    return () => {
      cancelled = true
    }
  }, [chatId, streaming])

  const act = useCallback(
    async (action: () => Promise<PredictionCheckResponse>) => {
      setRunning(true)
      setError(undefined)
      try {
        const next = await action()
        setState(next)
        setShownId(next.check?.id)
        if (next.check?.outcome !== 'pending') void reload()
      } catch (caught) {
        setError(errorMessage(caught))
      } finally {
        setRunning(false)
      }
    },
    [reload],
  )

  const check = state?.check ?? undefined
  if (chatId === undefined || state === undefined || check === undefined || check === null) {
    return undefined
  }
  if (check.outcome !== 'pending' && check.id !== shownId) return undefined
  return {
    check,
    setupComplete: state.setupComplete,
    running,
    error,
    onPredict: (prediction) => void act(() => submitPrediction(chatId, check.id, prediction)),
    onRerun: () => void act(() => rerunPrediction(chatId, check.id)),
  }
}
