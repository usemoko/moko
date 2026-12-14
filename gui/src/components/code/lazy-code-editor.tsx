import type { CodeLanguage } from '@moko/agent-contract'
import { lazy, Suspense } from 'react'

import { loadGrammar } from './editor-languages'
import type { NoteCodeEditorProps } from './note-code-editor'

const loadEditor = () => import('./note-code-editor')

const NoteCodeEditor = lazy(() =>
  loadEditor().then(({ NoteCodeEditor }) => ({ default: NoteCodeEditor })),
)

export function preloadCodeEditor(language: CodeLanguage): void {
  void loadEditor()
  void loadGrammar(language)
}

export function LazyCodeEditor(props: NoteCodeEditorProps) {
  return (
    <Suspense fallback={<div className="h-full min-h-0 overflow-hidden" />}>
      <NoteCodeEditor {...props} />
    </Suspense>
  )
}
