import type { ProjectSourcePartialPreview } from '@moko/agent-contract/project-sources'
import { useEffect, useRef, useState } from 'react'

import { confirmPreview, discardPreview } from './api'
import type { SourcesCore } from './use-sources-core'

export function usePartialPreview(core: SourcesCore) {
  const { projectId, busy, run, finish } = core
  const [preview, setPreview] = useState<ProjectSourcePartialPreview | undefined>(undefined)
  const [replaceSourceId, setReplaceSourceId] = useState<string | undefined>(undefined)
  const previewRef = useRef<ProjectSourcePartialPreview | undefined>(undefined)

  useEffect(() => {
    previewRef.current = preview
  }, [preview])

  useEffect(
    () => () => {
      const pending = previewRef.current
      previewRef.current = undefined
      if (pending !== undefined) {
        void discardPreview(projectId, pending.previewId).catch(() => {})
      }
    },
    [projectId],
  )

  const receive = (next: ProjectSourcePartialPreview, replaceId?: string): void => {
    setPreview(next)
    setReplaceSourceId(replaceId)
  }

  const clear = (): void => {
    setPreview(undefined)
    setReplaceSourceId(undefined)
  }

  const handleConfirm = async (): Promise<void> => {
    if (!preview || busy) return
    const { previewId } = preview
    await run(async () => {
      finish(await confirmPreview(projectId, previewId, replaceSourceId))
      clear()
    })
  }

  const handleCancel = async (): Promise<void> => {
    if (!preview || busy) return
    const { previewId } = preview
    await run(async () => {
      await discardPreview(projectId, previewId)
      clear()
    })
  }

  return { preview, receive, handleConfirm, handleCancel }
}

export type PartialPreviewApi = ReturnType<typeof usePartialPreview>
