import { useEffect, useRef, useState } from 'react'

const maxFileBytes = 64 * 1024
export const textFileAccept = '.txt,.md,.markdown'

export function useTextFiles(onInsert: (text: string) => void) {
  const insert = useRef(onInsert)
  insert.current = onInsert
  const pending = useRef<AbortController | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  useEffect(() => () => pending.current?.abort(), [])

  const read = async (files: File[]): Promise<void> => {
    if (!files.length || pending.current) return
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setError(undefined)
    try {
      if (files.some((file) => !/\.(?:txt|md|markdown)$/iu.test(file.name))) {
        throw new Error('Choose plain text or Markdown files.')
      }
      if (files.reduce((total, file) => total + file.size, 0) > maxFileBytes) {
        throw new Error('Choose up to 64 KB of text files at a time.')
      }
      const sections = await Promise.all(
        files.map(async (file) => `File: ${file.name}\n${await file.text()}`),
      )
      if (!controller.signal.aborted) insert.current(sections.join('\n\n'))
    } catch (caught) {
      if (!controller.signal.aborted) {
        setError(caught instanceof Error ? caught.message : 'Could not read the selected files.')
      }
    } finally {
      pending.current = undefined
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return { busy, error, read }
}
