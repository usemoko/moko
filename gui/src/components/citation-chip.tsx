import { Badge } from '@moko/ui/components/badge'
import { File, FileText, Link, Pilcrow } from 'lucide-react'

const ICONS = { pdf: FileText, url: Link, text: Pilcrow, file: File } as const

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
  const label = page === undefined ? name : `${name} · p. ${page}`
  const content = (
    <>
      <Icon size={12} strokeWidth={1.5} aria-hidden="true" />
      {label}
    </>
  )
  if (!onOpen) {
    return <Badge variant="outline">{content}</Badge>
  }
  return (
    <Badge variant="outline" render={<button type="button" />} onClick={onOpen}>
      {content}
    </Badge>
  )
}
