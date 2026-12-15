import type { EditorView } from '@codemirror/view'
import { useEffect, useMemo, useRef } from 'react'

import { CodeEditor } from './code-editor'
import type { CodeEditorProps } from './code-editor'
import { flashNote, noteMarks } from './code-note-marks'
import type { MarkedNote, NoteAnchor } from './code-note-marks'

const FLASH_MS = 900

export type FlashRequest = { id: string; nonce: number }

export interface NoteEditorOptions {
  positions?: ReadonlyMap<string, { from: number; to: number }>
  onOpen: (id: string) => void
  onAnchors?: (anchors: NoteAnchor[]) => void
  flashRequest?: FlashRequest | undefined
}

export interface NoteCodeEditorProps extends Omit<CodeEditorProps, 'extensions' | 'onView'> {
  marked: readonly MarkedNote[]
  noteOptions: NoteEditorOptions
}

function useNoteEditor(marked: readonly MarkedNote[], options: NoteEditorOptions) {
  const view = useRef<EditorView | undefined>(undefined)
  const latest = useRef(options)
  latest.current = options
  const extensions = useMemo(
    () =>
      noteMarks({
        notes: marked,
        ...(latest.current.positions === undefined ? {} : { saved: latest.current.positions }),
        onOpen: (id) => latest.current.onOpen(id),
        onAnchors: (anchors) => latest.current.onAnchors?.(anchors),
      }),
    [marked],
  )
  const { flashRequest } = options
  useEffect(() => {
    const current = view.current
    if (flashRequest === undefined || current === undefined) return
    current.dispatch({ effects: flashNote.of(flashRequest.id) })
    const timer = setTimeout(() => current.dispatch({ effects: flashNote.of(undefined) }), FLASH_MS)
    return () => clearTimeout(timer)
  }, [flashRequest])
  const onView = useMemo(
    () => (next: EditorView | undefined) => {
      view.current = next
    },
    [],
  )
  return { extensions, onView }
}

export function NoteCodeEditor({ marked, noteOptions, ...editorProps }: NoteCodeEditorProps) {
  const editor = useNoteEditor(marked, noteOptions)
  return <CodeEditor {...editorProps} extensions={editor.extensions} onView={editor.onView} />
}
