import type { ProjectSource, ProjectSourceMetadata } from '@moko/agent-contract/project-sources'
import { useCallback, useEffect, useState } from 'react'

import { listSources, upsertSource } from './api'

export interface SourcesCore {
  projectId: string
  sources: ProjectSourceMetadata[]
  setSources: React.Dispatch<React.SetStateAction<ProjectSourceMetadata[]>>
  loaded: boolean
  busy: boolean
  error: string | undefined
  open: ProjectSource | undefined
  setOpen: (source: ProjectSource | undefined) => void
  run: (work: () => Promise<void>) => Promise<void>
  reload: () => Promise<void>
  finish: (source: ProjectSource) => void
}

export function useSourcesCore(projectId: string): SourcesCore {
  const [sources, setSources] = useState<ProjectSourceMetadata[]>([])
  const [loaded, setLoaded] = useState(false)
  const [open, setOpen] = useState<ProjectSource | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  const run = useCallback(async (work: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setError(undefined)
    try {
      await work()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }, [])

  const reload = useCallback(async () => {
    await run(async () => {
      setSources(await listSources(projectId))
    })
    setLoaded(true)
  }, [projectId, run])

  useEffect(() => {
    void reload()
  }, [reload])

  const finish = useCallback((source: ProjectSource) => {
    setSources((prev) => upsertSource(prev, source))
    setOpen(source)
  }, [])

  return {
    projectId,
    sources,
    setSources,
    loaded,
    busy,
    error,
    open,
    setOpen,
    run,
    reload,
    finish,
  }
}
