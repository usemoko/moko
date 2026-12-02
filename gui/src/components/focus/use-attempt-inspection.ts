import type { FocusAttemptInspect } from '@moko/agent-contract/focus'
import { useRef, useState } from 'react'

export interface AttemptInspection {
  ordinal: number
  origin: string | undefined
  attempt: FocusAttemptInspect | undefined
  error: string | undefined
}

export function useAttemptInspection(load: (attemptId: string) => Promise<FocusAttemptInspect>) {
  const [inspection, setInspection] = useState<AttemptInspection | undefined>(undefined)
  const [loadingId, setLoadingId] = useState<string | undefined>(undefined)
  const latest = useRef(0)

  const handleOpen = async (
    attemptId: string,
    ordinal: number,
    origin: string | undefined,
  ): Promise<void> => {
    const token = ++latest.current
    setLoadingId(attemptId)
    setInspection({ ordinal, origin, attempt: undefined, error: undefined })
    try {
      const attempt = await load(attemptId)
      if (token === latest.current) {
        setInspection({ ordinal, origin, attempt, error: undefined })
      }
    } catch (error_) {
      if (token === latest.current) {
        const error = error_ instanceof Error ? error_.message : String(error_)
        setInspection({ ordinal, origin, attempt: undefined, error })
      }
    } finally {
      if (token === latest.current) {
        setLoadingId(undefined)
      }
    }
  }
  const handleClose = (): void => {
    latest.current += 1
    setLoadingId(undefined)
    setInspection(undefined)
  }
  return { inspection, loadingId, handleOpen, handleClose }
}
