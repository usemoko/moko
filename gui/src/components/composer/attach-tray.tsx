import { Button } from '@moko/ui/components/button'
import { Input } from '@moko/ui/components/input'
import { FileUp, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent } from 'react'

import { ComposerTray } from './composer-tray'
import { attachmentAccept } from './read-attachments'

function DropArea({ onFiles, busy }: { onFiles: (files: File[]) => void; busy: boolean }) {
  const [active, setActive] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const handleDrop = (event: DragEvent<HTMLButtonElement>): void => {
    event.preventDefault()
    setActive(false)
    const files = Array.from(event.dataTransfer.files)
    if (files.length > 0 && !busy) onFiles(files)
  }
  const handleChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const files = Array.from(event.target.files ?? [])
    if (files.length > 0) onFiles(files)
    event.target.value = ''
  }
  return (
    <>
      <button
        type="button"
        disabled={busy}
        data-active={active || undefined}
        onClick={() => input.current?.click()}
        onDragOver={(event) => {
          event.preventDefault()
          setActive(true)
        }}
        onDragLeave={() => setActive(false)}
        onDrop={handleDrop}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg border border-dashed px-3 py-2.5 text-start text-ui text-muted-foreground transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground disabled:cursor-default disabled:opacity-50 data-active:border-primary data-active:bg-primary/5"
      >
        <FileUp size={16} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
        <span className="min-w-0 flex-1 truncate">
          {busy ? 'Reading…' : 'Drop PDFs or text files, or click to choose'}
        </span>
      </button>
      <Input
        ref={input}
        hidden
        multiple
        type="file"
        accept={attachmentAccept}
        disabled={busy}
        aria-label="Choose files"
        onChange={handleChange}
      />
    </>
  )
}

export function AttachTray({
  open,
  onClose,
  onFiles,
  busy,
  error,
}: {
  open: boolean
  onClose: () => void
  onFiles: (files: File[]) => void
  busy: boolean
  error: string | undefined
}) {
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close.current()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])
  return (
    <ComposerTray open={open} name="attach" label="Attach files">
      {error ? (
        <p role="alert" className="px-1 text-ui text-destructive">
          {error}
        </p>
      ) : undefined}
      <div className="flex items-center gap-2">
        <DropArea onFiles={onFiles} busy={busy} />
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
          <X aria-hidden="true" />
        </Button>
      </div>
    </ComposerTray>
  )
}
