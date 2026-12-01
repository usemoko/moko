import type { FocusRecap as FocusRecapData } from '@moko/agent-contract/focus'
import { useCallback, useEffect, useState } from 'react'

import { loadFocus, runFocusRefresh } from './focus-recap-lib'

/**
 * Load + refresh state for Focus recap UI.
 */

interface FocusSnapshot {
  forChatId: string
  recap: FocusRecapData | undefined
  error: string | undefined
  status: 'loading' | 'ready' | 'error'
}

interface FocusRecapState {
  busy: boolean
  error: string | undefined
  visibleRecap: FocusRecapData | undefined
  generatedAt: number | undefined
  onRefresh: () => Promise<void>
}

function toErrorMessage(error_: unknown): string {
  return error_ instanceof Error ? error_.message : String(error_)
}

function readySnapshot(chatId: string, recap: FocusRecapData): FocusSnapshot {
  return { forChatId: chatId, recap, error: undefined, status: 'ready' }
}

function errorSnapshot(chatId: string, error: string, recap?: FocusRecapData): FocusSnapshot {
  return { forChatId: chatId, recap, error, status: 'error' }
}

async function loadSnapshot(chatId: string): Promise<FocusSnapshot> {
  try {
    return readySnapshot(chatId, await loadFocus(chatId))
  } catch (error_) {
    return errorSnapshot(chatId, toErrorMessage(error_))
  }
}

/**
 * @param {string} chatId - Standalone chat id
 * @returns {FocusRecapState} busy/error/recap plus refresh handler
 */
function useFocusRecap(chatId: string): FocusRecapState {
  const [snapshot, setSnapshot] = useState<FocusSnapshot>(() => ({
    forChatId: chatId,
    recap: undefined,
    error: undefined,
    status: 'loading',
  }))

  // Derive loading when chatId changes — no synchronous setState in the effect.
  const isStale = snapshot.forChatId !== chatId
  const busy = isStale || snapshot.status === 'loading'
  const error = isStale ? undefined : snapshot.error
  const visibleRecap = isStale ? undefined : snapshot.recap
  const generatedAt =
    typeof visibleRecap?.generatedAt === 'number' ? visibleRecap.generatedAt : undefined

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const next = await loadSnapshot(chatId)
      if (!cancelled) {
        setSnapshot(next)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [chatId])

  const onRefresh = useCallback(async () => {
    if (busy) {
      return
    }
    setSnapshot((prev) => ({ ...prev, status: 'loading', error: undefined }))
    try {
      await runFocusRefresh(chatId)
      setSnapshot(readySnapshot(chatId, await loadFocus(chatId)))
    } catch (error_) {
      setSnapshot((prev) => errorSnapshot(chatId, toErrorMessage(error_), prev.recap))
    }
  }, [busy, chatId])

  return { busy, error, visibleRecap, generatedAt, onRefresh }
}

export { useFocusRecap }
export type { FocusRecapState }
