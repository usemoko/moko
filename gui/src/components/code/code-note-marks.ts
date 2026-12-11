import { RangeSet, StateEffect, StateField } from '@codemirror/state'
import type { EditorState, Extension, Range } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  gutter,
  GutterMarker,
  ViewPlugin,
  WidgetType,
} from '@codemirror/view'
import type { DecorationSet } from '@codemirror/view'
import type { CodeNoteKind } from '@moko/agent-contract'

export const KIND_GLYPHS: Record<CodeNoteKind, string> = {
  mistake: '●',
  improve: '◆',
  question: '?',
  good: '✓',
}

export const KIND_LABELS: Record<CodeNoteKind, string> = {
  mistake: 'Mistake',
  improve: 'Could be better',
  question: 'Question',
  good: 'Good',
}

export function noteNumeral(number: number): string {
  return String.fromCodePoint(0x245f + number)
}

export interface MarkedNote {
  id: string
  number: number
  kind: CodeNoteKind
  fromLine: number
  toLine: number
  original: string
}

export interface NoteAnchor {
  id: string
  from: number
  to: number
  line: number
  stale: boolean
}

interface Anchored extends MarkedNote {
  from: number
  to: number
  stale: boolean
}

export interface NoteMarksOptions {
  notes: readonly MarkedNote[]
  saved?: ReadonlyMap<string, { from: number; to: number }>
  onOpen?: (id: string) => void
  onAnchors?: (anchors: NoteAnchor[]) => void
}

export const flashNote = StateEffect.define<string | undefined>()

const KIND_TOKENS: Record<CodeNoteKind, string> = {
  mistake: 'var(--destructive)',
  improve: 'var(--primary)',
  question: 'var(--muted-foreground)',
  good: 'var(--success)',
}

const kindRules = Object.fromEntries(
  (Object.keys(KIND_TOKENS) as CodeNoteKind[]).flatMap((kind) => [
    [`.cm-code-note-${kind}`, { color: KIND_TOKENS[kind] }],
    [
      `.cm-code-note.cm-code-note-${kind}`,
      {
        color: 'inherit',
        textDecoration: `underline 1px color-mix(in oklab, ${KIND_TOKENS[kind]} 70%, transparent)`,
        textUnderlineOffset: '3px',
      },
    ],
  ]),
)

const noteTheme = EditorView.theme({
  ...kindRules,
  '.cm-code-note-gutter .cm-gutterElement': {
    width: '1rem',
    textAlign: 'center',
    lineHeight: '1.6rem',
    cursor: 'pointer',
  },
  '.cm-code-note-marker': { fontSize: '0.6875rem' },
  '.cm-code-note-badge': {
    marginLeft: '0.75rem',
    cursor: 'pointer',
    fontFamily: 'var(--font-sans)',
    fontSize: '0.75rem',
  },
  '.cm-code-note-stale': { opacity: '0.5' },
  '.cm-code-note.cm-code-note-stale': { opacity: '1', textDecorationStyle: 'dashed' },
  '.cm-code-note-flash': {
    backgroundColor: 'color-mix(in oklab, var(--primary) 14%, transparent)',
  },
})

function initialAnchor(state: EditorState, note: MarkedNote, saved?: { from: number; to: number }) {
  const { doc } = state
  const clampLine = (line: number): number => Math.min(Math.max(line, 1), doc.lines)
  const from = saved ? Math.min(saved.from, doc.length) : doc.line(clampLine(note.fromLine)).from
  const to = saved
    ? Math.min(Math.max(saved.to, from), doc.length)
    : Math.max(from, doc.line(clampLine(note.toLine)).to)
  return { ...note, from, to, stale: doc.sliceString(from, to) !== note.original }
}

class NumberBadge extends WidgetType {
  constructor(readonly note: Anchored) {
    super()
  }

  override eq(other: NumberBadge): boolean {
    return other.note.id === this.note.id && other.note.stale === this.note.stale
  }

  toDOM(): HTMLElement {
    const badge = document.createElement('span')
    badge.className = `cm-code-note-badge cm-code-note-${this.note.kind}`
    if (this.note.stale) badge.classList.add('cm-code-note-stale')
    badge.dataset.codeNoteId = this.note.id
    badge.dataset.codeNoteBadge = ''
    badge.title = `Note ${noteNumeral(this.note.number)} · ${KIND_LABELS[this.note.kind]}`
    badge.setAttribute('aria-hidden', 'true')
    badge.textContent = noteNumeral(this.note.number)
    return badge
  }

  override ignoreEvent(): boolean {
    return false
  }
}

class KindMarker extends GutterMarker {
  constructor(readonly note: Anchored) {
    super()
  }

  override eq(other: KindMarker): boolean {
    return other.note.id === this.note.id && other.note.stale === this.note.stale
  }

  override toDOM(): Node {
    const marker = document.createElement('span')
    marker.className = `cm-code-note-marker cm-code-note-${this.note.kind}`
    if (this.note.stale) marker.classList.add('cm-code-note-stale')
    marker.dataset.codeNoteMarker = this.note.kind
    marker.dataset.codeNoteId = this.note.id
    marker.title = `Note ${noteNumeral(this.note.number)} · ${KIND_LABELS[this.note.kind]}`
    marker.setAttribute('aria-hidden', 'true')
    marker.textContent = KIND_GLYPHS[this.note.kind]
    return marker
  }
}

function decorate(state: EditorState, notes: readonly Anchored[], flashed?: string) {
  const ranges: Range<Decoration>[] = []
  for (const note of notes) {
    const stale = note.stale ? ' cm-code-note-stale' : ''
    if (note.to > note.from) {
      ranges.push(
        Decoration.mark({ class: `cm-code-note cm-code-note-${note.kind}${stale}` }).range(
          note.from,
          note.to,
        ),
      )
    }
    ranges.push(
      Decoration.widget({ widget: new NumberBadge(note), side: 1 }).range(
        state.doc.lineAt(note.to).to,
      ),
    )
    if (note.id === flashed) {
      const first = state.doc.lineAt(note.from).number
      const last = state.doc.lineAt(note.to).number
      for (let line = first; line <= last; line += 1) {
        ranges.push(
          Decoration.line({ class: 'cm-code-note-flash' }).range(state.doc.line(line).from),
        )
      }
    }
  }
  return Decoration.set(ranges, true)
}

export function noteMarks({ notes, saved, onOpen, onAnchors }: NoteMarksOptions): Extension {
  const anchors = StateField.define<{ notes: Anchored[]; flashed?: string }>({
    create: (state) => ({
      notes: notes.map((note) => initialAnchor(state, note, saved?.get(note.id))),
    }),
    update(value, tr) {
      let next = value
      if (tr.docChanged) {
        next = {
          ...next,
          notes: next.notes.map((note) => {
            const from = tr.changes.mapPos(note.from, -1)
            const to = Math.max(from, tr.changes.mapPos(note.to, 1))
            return {
              ...note,
              from,
              to,
              stale: tr.state.doc.sliceString(from, to) !== note.original,
            }
          }),
        }
      }
      for (const effect of tr.effects) {
        if (effect.is(flashNote)) {
          next =
            effect.value === undefined ? { notes: next.notes } : { ...next, flashed: effect.value }
        }
      }
      return next
    },
  })
  const decorations = StateField.define<DecorationSet>({
    create: (state) => decorate(state, state.field(anchors).notes, state.field(anchors).flashed),
    update: (value, tr) => {
      const before = tr.startState.field(anchors, false)
      const after = tr.state.field(anchors)
      return before === after ? value : decorate(tr.state, after.notes, after.flashed)
    },
    provide: (field) => EditorView.decorations.from(field),
  })
  const report = (state: EditorState): void =>
    onAnchors?.(
      state.field(anchors).notes.map((note) => ({
        id: note.id,
        from: note.from,
        to: note.to,
        line: state.doc.lineAt(note.from).number,
        stale: note.stale,
      })),
    )
  const openFromTarget = (target: EventTarget | null): boolean => {
    const id =
      target instanceof HTMLElement
        ? target.closest<HTMLElement>('[data-code-note-id]')?.dataset.codeNoteId
        : undefined
    if (id === undefined || onOpen === undefined) return false
    onOpen(id)
    return true
  }
  return [
    noteTheme,
    anchors,
    decorations,
    gutter({
      class: 'cm-code-note-gutter',
      markers: (view) =>
        RangeSet.of(
          view.state
            .field(anchors)
            .notes.map((note) => new KindMarker(note).range(view.state.doc.lineAt(note.from).from)),
          true,
        ),
      domEventHandlers: {
        mousedown: (_view, _line, event) => openFromTarget(event.target),
      },
    }),
    EditorView.domEventHandlers({
      mousedown: (event) => openFromTarget(event.target),
    }),
    EditorView.updateListener.of((update) => {
      if (update.startState.field(anchors, false)?.notes !== update.state.field(anchors).notes) {
        const { state } = update
        queueMicrotask(() => report(state))
      }
    }),
    ViewPlugin.define((view) => {
      const { state } = view
      queueMicrotask(() => report(state))
      return {}
    }),
  ]
}
