import { Button } from '@moko/ui/components/button'
import { Input } from '@moko/ui/components/input'
import { useRef, useState } from 'react'
import type { ChangeEvent, DragEvent } from 'react'

import { SOURCE_FILE_ACCEPT } from './api'

export function Dropzone({
  onFile,
  busy = false,
}: {
  onFile: (file: File) => void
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
      onDragOver={handleDragOver}
      onDragLeave={() => setActive(false)}
      onDrop={handleDrop}
      className={`flex flex-col items-center gap-2 rounded-lg border border-dashed p-6 text-center text-ui text-muted-foreground${active ? ' bg-muted' : ''}`}
    >
      <p>Drop a PDF or text file here, or choose a file.</p>
      <Button type="button" variant="outline" disabled={busy} onClick={handlePick}>
        Choose a file
      </Button>
      <Input
        ref={inputRef}
        hidden
        type="file"
        accept={SOURCE_FILE_ACCEPT}
        disabled={busy}
        onChange={handleChange}
      />
      <p className="text-meta">For links or pasted notes, use Add source.</p>
    </div>
  )
}
