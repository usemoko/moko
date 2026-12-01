import type { ProjectFocusRecap as ProjectFocusRecapData } from '@moko/agent-contract/focus'
import { useCallback, useEffect, useState } from 'react'

import { loadProjectFocus, runProjectFocusRefresh } from './focus-recap-lib'

/**
 * Load + refresh state for Project Focus recap UI (#93).
 */

interface Snapshot {
  forProjectId: string
  recap: ProjectFocusRecapData | undefined
  error: string | undefined
  status: 'loading' | 'ready' | 'error'
}

interface ProjectFocusRecapState {
  busy: boolean
  error: string | undefined
  visibleRecap: ProjectFocusRecapData | undefined
  generatedAt: number | undefined
  onRefresh: () => Promise<void>
}

function toErrorMessage(error_: unknown): string {
  return error_ instanceof Error ? error_.message : String(error_)
}

function readySnapshot(projectId: string, recap: ProjectFocusRecapData): Snapshot {
  return { forProjectId: projectId, recap, error: undefined, status: 'ready' }
}

function errorSnapshot(projectId: string, error: string, recap?: ProjectFocusRecapData): Snapshot {
  return { forProjectId: projectId, recap, error, status: 'error' }
}

async function loadSnapshot(projectId: string): Promise<Snapshot> {
  try {
    return readySnapshot(projectId, await loadProjectFocus(projectId))
  } catch (error_) {
    return errorSnapshot(projectId, toErrorMessage(error_))
  }
}

/**
 * @param {string} projectId - Project id
 * @returns {ProjectFocusRecapState} busy/error/recap plus refresh handler
 */
function useProjectFocusRecap(projectId: string): ProjectFocusRecapState {
  const [snapshot, setSnapshot] = useState<Snapshot>(() => ({
    forProjectId: projectId,
    recap: undefined,
    error: undefined,
    status: 'loading',
  }))

  const isStale = snapshot.forProjectId !== projectId
  const busy = isStale || snapshot.status === 'loading'
  const error = isStale ? undefined : snapshot.error
  const visibleRecap = isStale ? undefined : snapshot.recap
  const generatedAt =
    typeof visibleRecap?.generatedAt === 'number' ? visibleRecap.generatedAt : undefined

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const next = await loadSnapshot(projectId)
      if (!cancelled) {
        setSnapshot(next)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [projectId])

  const onRefresh = useCallback(async () => {
    if (busy) {
      return
    }
    setSnapshot((prev) => ({ ...prev, status: 'loading', error: undefined }))
    try {
      await runProjectFocusRefresh(projectId)
      setSnapshot(readySnapshot(projectId, await loadProjectFocus(projectId)))
    } catch (error_) {
      setSnapshot((prev) => errorSnapshot(projectId, toErrorMessage(error_), prev.recap))
    }
  }, [busy, projectId])

  return { busy, error, visibleRecap, generatedAt, onRefresh }
}

export { useProjectFocusRecap }
export type { ProjectFocusRecapState }
