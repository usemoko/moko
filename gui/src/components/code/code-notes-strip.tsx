import type { CodeNoteKind } from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import { Item, ItemContent, ItemMedia } from '@moko/ui/components/item'
import { SectionHeader } from '@moko/ui/components/section-header'
import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'

import { transition } from '../../lib/motion'
import { KIND_GLYPHS, KIND_LABELS, noteNumeral } from './code-note-marks'
import type { ShownNote } from './use-code-notes'

const KIND_TONES: Record<CodeNoteKind, string> = {
  mistake: 'text-destructive',
  improve: 'text-primary',
  question: 'text-muted-foreground',
  good: 'text-success',
}

export interface CodeNotesStripProps {
  version: number
  notes: readonly ShownNote[]
  openId: string | undefined
  onToggle: (id: string | undefined) => void
  onDismiss?: (id: string) => void
  onAsk?: (note: ShownNote) => void
}

function lineLabel(note: ShownNote): string {
  const span = note.toLine - note.fromLine
  return span > 0 ? `Lines ${note.line}–${note.line + span}` : `Line ${note.line}`
}

function NoteBody({
  note,
  onDismiss,
  onAsk,
}: {
  note: ShownNote
  onDismiss?: (id: string) => void
  onAsk?: (note: ShownNote) => void
}) {
  const [whyOpen, setWhyOpen] = useState(false)
  return (
    <motion.div
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: 'auto', opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={transition.base}
      className="overflow-hidden"
    >
      <div className="flex flex-col gap-2 px-2.5 pb-2.5 text-ui">
        <p>{note.nudge}</p>
        {whyOpen && note.why !== undefined ? (
          <p className="text-muted-foreground">
            {note.why}
            {note.ref === undefined ? undefined : (
              <>
                {' '}
                <a href={note.ref.url} target="_blank" rel="noreferrer noopener">
                  {note.ref.label}
                </a>
              </>
            )}
          </p>
        ) : undefined}
        <div className="flex items-center gap-1">
          {note.why === undefined ? undefined : (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-expanded={whyOpen}
              onClick={() => setWhyOpen((open) => !open)}
            >
              Why
            </Button>
          )}
          <span className="ms-auto flex items-center gap-1">
            {onAsk === undefined ? undefined : (
              <Button type="button" variant="ghost" size="xs" onClick={() => onAsk(note)}>
                Ask in chat
              </Button>
            )}
            {onDismiss === undefined ? undefined : (
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => onDismiss(note.id)}
              >
                Got it
              </Button>
            )}
          </span>
        </div>
      </div>
    </motion.div>
  )
}

function NoteRow({
  note,
  version,
  open,
  onToggle,
  onDismiss,
  onAsk,
}: {
  note: ShownNote
  version: number
  open: boolean
  onToggle: (id: string | undefined) => void
  onDismiss?: (id: string) => void
  onAsk?: (note: ShownNote) => void
}) {
  const label = `Note ${noteNumeral(note.number)} · ${lineLabel(note)} · ${KIND_LABELS[note.kind]}`
  return (
    <li
      className={note.stale ? 'rounded-lg border opacity-60' : 'rounded-lg border'}
      data-stale={note.stale ? '' : undefined}
    >
      <Item
        size="xs"
        className="text-meta"
        render={<button type="button" />}
        aria-expanded={open}
        aria-label={note.stale ? `${label} · edited since v${version}` : label}
        onClick={() => onToggle(open ? undefined : note.id)}
      >
        <ItemMedia className={`w-4 ${KIND_TONES[note.kind]}`} aria-hidden="true">
          {KIND_GLYPHS[note.kind]}
        </ItemMedia>
        <ItemContent className="min-w-0 flex-row items-baseline gap-2">
          <span className="shrink-0 text-foreground">{noteNumeral(note.number)}</span>
          <span className="shrink-0 text-muted-foreground">
            {lineLabel(note)} · {KIND_LABELS[note.kind]}
            {note.stale ? ` · edited since v${version}` : ''}
          </span>
          {open ? undefined : (
            <span className="min-w-0 truncate text-muted-foreground">{note.nudge}</span>
          )}
        </ItemContent>
      </Item>
      <AnimatePresence initial={false}>
        {open ? (
          <NoteBody
            key="body"
            note={note}
            {...(onDismiss === undefined ? {} : { onDismiss })}
            {...(onAsk === undefined ? {} : { onAsk })}
          />
        ) : undefined}
      </AnimatePresence>
    </li>
  )
}

export function CodeNotesStrip({
  version,
  notes,
  openId,
  onToggle,
  onDismiss,
  onAsk,
}: CodeNotesStripProps) {
  if (notes.length === 0) return undefined
  return (
    <section aria-label={`Notes on v${version}`} className="flex shrink-0 flex-col gap-1">
      <SectionHeader as="h3" title={`Notes on v${version} · ${notes.length}`} />
      <ul className="flex max-h-64 flex-col gap-1.5 overflow-y-auto">
        {notes.map((note) => (
          <NoteRow
            key={note.id}
            note={note}
            version={version}
            open={note.id === openId}
            onToggle={onToggle}
            {...(onDismiss === undefined ? {} : { onDismiss })}
            {...(onAsk === undefined ? {} : { onAsk })}
          />
        ))}
      </ul>
    </section>
  )
}
