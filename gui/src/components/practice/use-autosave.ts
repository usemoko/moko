import { useEffect, useRef, useState } from 'react'

import type { PracticeActionHandler } from './practice-status'

export const AUTOSAVE_MS = 1500

export function useAutosave(
  problemId: string | undefined,
  active: boolean,
  draft: string,
  initialDraft: string,
  onAction: PracticeActionHandler,
): boolean {
  const [saved, setSaved] = useState(false)
  const lastSaved = useRef(initialDraft)
  const onActionRef = useRef(onAction)
  onActionRef.current = onAction

  useEffect(() => {
    lastSaved.current = initialDraft
    setSaved(false)
  }, [problemId, initialDraft])

  useEffect(() => {
    if (!active || problemId === undefined || draft === lastSaved.current) {
      return
    }
    setSaved(false)
    const timer = setTimeout(() => {
      onActionRef
        .current(problemId, { action: 'save-draft', draft }, { silent: true })
        .then(() => {
          lastSaved.current = draft
          setSaved(true)
        })
        .catch(() => undefined)
    }, AUTOSAVE_MS)
    return () => clearTimeout(timer)
  }, [active, problemId, draft])

  return saved
}
