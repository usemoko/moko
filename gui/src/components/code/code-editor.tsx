import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { indentOnInput } from '@codemirror/language'
import { Compartment, EditorState } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { drawSelection, EditorView, keymap, lineNumbers } from '@codemirror/view'
import type { CodeLanguage } from '@moko/agent-contract'
import { use, useEffect, useRef, useState } from 'react'

import { loadGrammar } from './editor-languages'
import { editorAppearance, languageSupport } from './editor-theme'

export interface CodeEditorProps {
  value: string
  language: CodeLanguage
  label: string
  readOnly?: boolean
  onChange?: (text: string) => void
  extensions?: Extension
  onView?: (view: EditorView | undefined) => void
}

function editability(readOnly: boolean): Extension {
  return [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]
}

const NO_EXTENSIONS: Extension = []

const keepEscapeInEditor = EditorView.domEventHandlers({
  keydown: (event) => {
    if (event.key === 'Escape') event.stopPropagation()
    return false
  },
})

export function CodeEditor({
  value,
  language,
  label,
  readOnly = false,
  onChange,
  extensions = NO_EXTENSIONS,
  onView,
}: CodeEditorProps) {
  const [initialLanguage] = useState(language)
  const initialGrammar = use(loadGrammar(initialLanguage))
  const configuredLanguage = useRef(initialLanguage)
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | undefined>(undefined)
  const compartments = useRef({
    language: new Compartment(),
    editable: new Compartment(),
    extra: new Compartment(),
    label: new Compartment(),
  })
  const changeRef = useRef(onChange)
  changeRef.current = onChange

  useEffect(() => {
    const parent = host.current
    if (parent === null) return
    const { current: slots } = compartments
    const created = new EditorView({
      parent,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          history(),
          drawSelection(),
          indentOnInput(),
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          keepEscapeInEditor,
          editorAppearance,
          slots.language.of(languageSupport(initialLanguage, initialGrammar)),
          slots.editable.of(editability(readOnly)),
          slots.label.of(EditorView.contentAttributes.of({ 'aria-label': label })),
          slots.extra.of(extensions),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) changeRef.current?.(update.state.doc.toString())
          }),
        ],
      }),
    })
    view.current = created
    onView?.(created)
    return () => {
      onView?.(undefined)
      created.destroy()
      view.current = undefined
    }
  }, [])

  useEffect(() => {
    const current = view.current
    if (current === undefined || current.state.doc.toString() === value) return
    current.dispatch({ changes: { from: 0, to: current.state.doc.length, insert: value } })
  }, [value])

  useEffect(() => {
    if (configuredLanguage.current === language) return
    let live = true
    void loadGrammar(language).then((grammar) => {
      if (!live) return
      configuredLanguage.current = language
      view.current?.dispatch({
        effects: compartments.current.language.reconfigure(languageSupport(language, grammar)),
      })
    })
    return () => {
      live = false
    }
  }, [language])

  useEffect(() => {
    view.current?.dispatch({
      effects: compartments.current.editable.reconfigure(editability(readOnly)),
    })
  }, [readOnly])

  useEffect(() => {
    view.current?.dispatch({
      effects: compartments.current.label.reconfigure(
        EditorView.contentAttributes.of({ 'aria-label': label }),
      ),
    })
  }, [label])

  useEffect(() => {
    view.current?.dispatch({ effects: compartments.current.extra.reconfigure(extensions) })
  }, [extensions])

  return <div ref={host} className="h-full min-h-0 overflow-hidden" />
}
