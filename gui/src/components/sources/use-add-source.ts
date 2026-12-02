import type { ProjectSourceCreateBody } from '@moko/agent-contract/project-sources'
import { useState } from 'react'

import { createSource, fileToBase64 } from './api'
import type { CreateResult, PdfSourceBody } from './api'
import type { PartialPreviewApi } from './use-partial-preview'
import type { SourcesCore } from './use-sources-core'

export type AddTab = 'file' | 'link' | 'paste'

export function isPdf(file: File): boolean {
  return file.type === 'application/pdf' || /\.pdf$/iu.test(file.name)
}

export function pdfBody(name: string, dataBase64: string, replaceSourceId?: string): PdfSourceBody {
  return replaceSourceId === undefined
    ? { kind: 'pdf', name, dataBase64 }
    : { kind: 'pdf', name, dataBase64, replaceSourceId }
}

export function useApplyResult(core: SourcesCore, previewApi: PartialPreviewApi) {
  return (result: CreateResult, replaceSourceId?: string): void => {
    if (result.kind === 'preview') {
      previewApi.receive(result.preview, replaceSourceId)
      return
    }
    core.finish(result.source)
  }
}

export function useAddSource(core: SourcesCore, previewApi: PartialPreviewApi) {
  const apply = useApplyResult(core, previewApi)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [tab, setTab] = useState<AddTab>('file')
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [text, setText] = useState('')
  const [file, setFile] = useState<File | undefined>(undefined)
  const [urlRejected, setUrlRejected] = useState(false)

  const handleOpen = (): void => {
    setName('')
    setUrl('')
    setText('')
    setFile(undefined)
    setUrlRejected(false)
    setTab('file')
    setDialogOpen(true)
  }

  const createFromFile = async (picked: File, fileName: string): Promise<void> => {
    const body: ProjectSourceCreateBody = isPdf(picked)
      ? pdfBody(fileName, await fileToBase64(picked))
      : { kind: 'file', name: fileName, text: await picked.text() }
    apply(await createSource(core.projectId, body))
    setDialogOpen(false)
  }

  const handleSubmitFile = async (): Promise<void> => {
    if (!file || core.busy) return
    await core.run(() => createFromFile(file, name.trim() || file.name))
  }

  const handleDropFile = async (dropped: File): Promise<void> => {
    if (core.busy) return
    await core.run(() => createFromFile(dropped, dropped.name))
  }

  const handleSubmitLink = async (): Promise<void> => {
    const trimmed = url.trim()
    if (!trimmed || core.busy) return
    await core.run(async () => {
      try {
        setUrlRejected(false)
        apply(await createSource(core.projectId, { kind: 'url', url: trimmed }))
        setDialogOpen(false)
      } catch (caught) {
        setUrlRejected(true)
        setName(trimmed)
        setTab('paste')
        throw caught
      }
    })
  }

  const handleSubmitPaste = async (): Promise<void> => {
    const trimmed = name.trim()
    if (!trimmed || core.busy) return
    await core.run(async () => {
      apply(
        await createSource(core.projectId, {
          kind: 'text',
          name: trimmed,
          text,
        }),
      )
      setDialogOpen(false)
    })
  }

  return {
    dialogOpen,
    setDialogOpen,
    tab,
    setTab,
    name,
    setName,
    url,
    setUrl,
    text,
    setText,
    file,
    setFile,
    urlRejected,
    handleOpen,
    handleSubmitFile,
    handleDropFile,
    handleSubmitLink,
    handleSubmitPaste,
  }
}

export type AddSourceApi = ReturnType<typeof useAddSource>
