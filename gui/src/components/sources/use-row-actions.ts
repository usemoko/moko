import type { ProjectSource, ProjectSourceMetadata } from '@moko/agent-contract/project-sources'
import { useState } from 'react'

import {
  createSource,
  fileToBase64,
  getSource,
  patchSource,
  refreshUrlSource,
  removeSource,
} from './api'
import { isPdf, pdfBody, useApplyResult } from './use-add-source'
import type { PartialPreviewApi } from './use-partial-preview'
import type { SourcesCore } from './use-sources-core'

export function useRename(core: SourcesCore) {
  const [renamingId, setRenamingId] = useState<string | undefined>(undefined)
  const [value, setValue] = useState('')

  const handleStart = (source: ProjectSourceMetadata): void => {
    setRenamingId(source.id)
    setValue(source.name)
  }

  const handleCancel = (): void => setRenamingId(undefined)

  const handleSave = async (): Promise<void> => {
    const id = renamingId
    const trimmed = value.trim()
    if (id === undefined || core.busy) return
    if (!trimmed) {
      setRenamingId(undefined)
      return
    }
    await core.run(async () => {
      const updated = await patchSource(core.projectId, id, { name: trimmed })
      core.setSources((prev) =>
        prev.map((row) => (row.id === id ? { ...row, name: trimmed } : row)),
      )
      if (core.open?.id === id) core.setOpen(updated)
      setRenamingId(undefined)
    })
  }

  return { renamingId, value, setValue, handleStart, handleCancel, handleSave }
}

export function useReplace(core: SourcesCore, previewApi: PartialPreviewApi) {
  const apply = useApplyResult(core, previewApi)
  const [target, setTarget] = useState<ProjectSource | undefined>(undefined)
  const [name, setName] = useState('')
  const [text, setText] = useState('')

  const handleStart = async (row: ProjectSourceMetadata): Promise<void> => {
    await core.run(async () => {
      const source = await getSource(core.projectId, row.id)
      setName(source.name)
      setText(source.passagesWithheld === true ? '' : source.passages.map((p) => p.text).join(''))
      setTarget(source)
    })
  }

  const handleClose = (): void => setTarget(undefined)

  const handleSubmitText = async (): Promise<void> => {
    const trimmed = name.trim()
    if (!target || !trimmed || core.busy) return
    await core.run(async () => {
      core.finish(
        await patchSource(core.projectId, target.id, {
          kind: 'text',
          name: trimmed,
          text,
        }),
      )
      setTarget(undefined)
    })
  }

  const handleFile = async (file: File): Promise<void> => {
    if (!target || core.busy) return
    await core.run(async () => {
      if (isPdf(file)) {
        const body = pdfBody(file.name, await fileToBase64(file), target.id)
        apply(await createSource(core.projectId, body), target.id)
      } else {
        core.finish(
          await patchSource(core.projectId, target.id, {
            kind: 'file',
            name: file.name,
            text: await file.text(),
          }),
        )
      }
      setTarget(undefined)
    })
  }

  return {
    target,
    name,
    setName,
    text,
    setText,
    handleStart,
    handleClose,
    handleSubmitText,
    handleFile,
  }
}

export function useRemoveAndOpen(core: SourcesCore) {
  const [pending, setPending] = useState<ProjectSourceMetadata | undefined>(undefined)

  const handleOpenSource = async (id: string): Promise<void> => {
    await core.run(async () => {
      core.setOpen(await getSource(core.projectId, id))
    })
  }

  const handleRefresh = async (): Promise<void> => {
    const current = core.open
    if (!current || current.kind !== 'url' || core.busy) return
    await core.run(async () => {
      core.finish(await refreshUrlSource(core.projectId, current.id))
    })
  }

  const handleConfirmRemove = async (): Promise<void> => {
    if (pending === undefined || core.busy) return
    const id = pending.id
    setPending(undefined)
    await core.run(async () => {
      await removeSource(core.projectId, id)
      core.setSources((prev) => prev.filter((row) => row.id !== id))
      if (core.open?.id === id) core.setOpen(undefined)
    })
  }

  return {
    pending,
    setPending,
    handleOpenSource,
    handleRefresh,
    handleConfirmRemove,
  }
}
