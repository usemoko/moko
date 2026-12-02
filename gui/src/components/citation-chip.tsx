import { File, FileText, Link, Pilcrow } from 'lucide-react'

const ICONS = { pdf: FileText, url: Link, text: Pilcrow, file: File } as const

const STYLE =
  'inline-flex items-center gap-1 rounded-full border border-border bg-secondary px-2 py-0.5 text-meta hover:bg-muted'

export function CitationChip({
  name,
  page,
  kind,
  onOpen,
}: {
  name: string
  page?: number
  kind?: 'text' | 'file' | 'pdf' | 'url'
  onOpen?: () => void
}) {
  const Icon = ICONS[kind ?? 'file']
  const label = page !== undefined ? `${name} · p. ${page}` : name
  const content = (
    <>
      <Icon size={16} strokeWidth={1.5} aria-hidden="true" />
      {label}
    </>
  )
  if (!onOpen) return <span className={STYLE}>{content}</span>
  return (
    <button type="button" className={STYLE} onClick={onOpen}>
      {content}
    </button>
  )
}
