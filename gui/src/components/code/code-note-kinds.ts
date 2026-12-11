import type { CodeNoteKind } from '@moko/agent-contract'

interface NoteKindStyle {
  label: string
  glyph: string
  color: string
  textClass: string
}

export const NOTE_KIND_STYLES: Record<CodeNoteKind, NoteKindStyle> = {
  mistake: {
    label: 'Mistake',
    glyph: '●',
    color: 'var(--destructive)',
    textClass: 'text-destructive',
  },
  improve: {
    label: 'Could be better',
    glyph: '◆',
    color: 'var(--primary)',
    textClass: 'text-primary',
  },
  question: {
    label: 'Question',
    glyph: '?',
    color: 'var(--muted-foreground)',
    textClass: 'text-muted-foreground',
  },
  good: { label: 'Good', glyph: '✓', color: 'var(--success)', textClass: 'text-success' },
}
