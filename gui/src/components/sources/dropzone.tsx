import { Button } from '@moko/ui/components/button'
import { Input } from '@moko/ui/components/input'
import { FileUp } from 'lucide-react'
import { useRef, useState } from 'react'
import type { ChangeEvent, DragEvent } from 'react'

import { SOURCE_FILE_ACCEPT } from './api'

export function Dropzone({
  onFile,
  onAdd,
  empty = false,
  busy = false,
}: {
  onFile: (file: File) => void
  onAdd: () => void
  empty?: boolean
  busy?: boolean
}) {
  const [active, setActive] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const handleDragOver = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    setActive(true)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    setActive(false)
    const file = event.dataTransfer.files[0]
    if (file && !busy) {
      onFile(file)
    }
  }

  const handlePick = (): void => inputRef.current?.click()
  const handleChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0]
    if (file) {
      onFile(file)
    }
    event.target.value = ''
  }

  return (
    <div
      data-testid="sources-dropzone"
      data-active={active || undefined}
      data-empty={empty || undefined}
      onDragOver={handleDragOver}
      onDragLeave={() => setActive(false)}
      onDrop={handleDrop}
      className="flex items-center gap-3 rounded-lg border border-dashed px-4 py-3 text-ui text-muted-foreground transition-colors data-active:border-primary data-active:bg-primary/5 data-empty:flex-col data-empty:py-10 data-empty:text-center"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-md border bg-muted">
        <FileUp size={16} strokeWidth={1.5} aria-hidden="true" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {empty ? <p className="text-ui text-foreground">No sources yet</p> : undefined}
        <p className={empty ? 'text-meta' : undefined}>
          {empty
            ? 'Drop a PDF or text file here, or add notes and web pages Moko should teach from.'
            : 'Drop a PDF or text file here to add it.'}
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={handlePick}>
          Choose a file
        </Button>
        {empty ? (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onAdd}>
            Add a link or notes
          </Button>
        ) : undefined}
      </div>
      <Input
        ref={inputRef}
        hidden
        type="file"
        accept={SOURCE_FILE_ACCEPT}
        disabled={busy}
        onChange={handleChange}
      />
    </div>
  )
}
