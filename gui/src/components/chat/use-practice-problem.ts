import { useCallback, useEffect, useState } from 'react'

import { getPractice } from '../../lib/chat'
import type { PracticeProblem } from '../../lib/chat'

export function usePracticeProblem(chatId?: string) {
  const [problem, setProblem] = useState<PracticeProblem | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  const reload = useCallback(async (): Promise<void> => {
    if (chatId === undefined) {
      setProblem(null)
      setLoaded(true)
      return
    }
    setLoaded(false)
    try {
      setProblem(await getPractice(chatId))
      setError(undefined)
    } catch (err) {
      setProblem(null)
      setError(err instanceof Error ? err.message : String(err))
    }
    setLoaded(true)
  }, [chatId])

  useEffect(() => {
    void reload()
  }, [reload])

  return { problem, setProblem, error, loaded, reload }
}
