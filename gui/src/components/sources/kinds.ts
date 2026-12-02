import { File, FileText, Link, Pilcrow } from 'lucide-react'

export type SourceKind = 'text' | 'file' | 'pdf' | 'url'

export const KIND_ICONS = {
  pdf: FileText,
  url: Link,
  text: Pilcrow,
  file: File,
} as const

export const KIND_LABELS: Record<SourceKind, string> = {
  pdf: 'PDF',
  url: 'Web page',
  text: 'Pasted text',
  file: 'File',
}

export function hostOf(url: string): string | undefined {
  try {
    return new URL(url).host
  } catch {
    return undefined
  }
}

export function formatFetched(fetchedAt: number): string {
  return new Date(fetchedAt).toLocaleDateString()
}
