import { useState } from 'react'
import type { DragEvent } from 'react'

export function Dropzone({ onFile }: { onFile: (file: File) => void }) {
  const [active, setActive] = useState(false)

  const handleDragOver = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    setActive(true)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    setActive(false)
    const file = event.dataTransfer.files[0]
    if (file) onFile(file)
  }

  return (
    <div
      data-testid="sources-dropzone"
      onDragOver={handleDragOver}
      onDragLeave={() => setActive(false)}
      onDrop={handleDrop}
      className={`rounded-xl border border-dashed p-6 text-center text-ui text-muted-foreground${active ? ' bg-muted' : ''}`}
    >
      Drop PDFs or text files here, or paste a link
    </div>
  )
}
