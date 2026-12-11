import { javascript } from '@codemirror/lang-javascript'
import { python } from '@codemirror/lang-python'
import { HighlightStyle, indentUnit, syntaxHighlighting } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import type { CodeLanguage } from '@moko/agent-contract'

const tone = (token: string, share = 80): string =>
  `color-mix(in oklab, var(${token}) ${share}%, var(--foreground))`

export const mokoEditorTheme = EditorView.theme({
  '&': {
    height: '100%',
    color: 'var(--foreground)',
    backgroundColor: 'var(--background)',
    fontSize: '0.8125rem',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'var(--font-mono)',
    lineHeight: '1.6',
  },
  '.cm-content': {
    caretColor: 'var(--primary)',
    padding: '0.5rem 0',
  },
  '.cm-line': { padding: '0 0.75rem 0 0.5rem' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--primary)', borderLeftWidth: '2px' },
  '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-content ::selection':
    { backgroundColor: 'color-mix(in oklab, var(--primary) 22%, transparent)' },
  '.cm-gutters': {
    backgroundColor: 'var(--background)',
    color: 'var(--muted-foreground)',
    border: 'none',
    fontSize: '0.75rem',
    fontVariantNumeric: 'tabular-nums',
  },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 0.25rem 0 0.75rem', lineHeight: '1.6rem' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'transparent' },
  '.cm-placeholder': { color: 'var(--muted-foreground)' },
  '&.cm-editor[contenteditable=false] .cm-cursor, .cm-content[contenteditable=false]': {
    caretColor: 'transparent',
  },
})

export const mokoHighlightStyle = HighlightStyle.define([
  {
    tag: [tags.keyword, tags.controlKeyword, tags.moduleKeyword, tags.operatorKeyword],
    color: tone('--primary'),
  },
  { tag: [tags.definitionKeyword, tags.modifier, tags.self], color: tone('--primary') },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: tone('--success', 70) },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: tone('--warning', 75) },
  {
    tag: [tags.function(tags.variableName), tags.function(tags.definition(tags.variableName))],
    color: 'var(--chart-5)',
  },
  {
    tag: [tags.className, tags.typeName, tags.definition(tags.className)],
    color: 'var(--chart-5)',
  },
  {
    tag: [tags.comment, tags.lineComment, tags.blockComment],
    color: 'var(--muted-foreground)',
    fontStyle: 'italic',
  },
  { tag: [tags.operator, tags.punctuation, tags.bracket], color: tone('--muted-foreground', 60) },
  { tag: [tags.propertyName, tags.variableName], color: 'var(--foreground)' },
  { tag: tags.invalid, color: 'var(--destructive)' },
])

export function languageSupport(language: CodeLanguage): Extension {
  if (language === 'python') {
    return [python(), indentUnit.of('    '), EditorState.tabSize.of(4)]
  }
  if (language === 'javascript') {
    return [javascript(), indentUnit.of('  '), EditorState.tabSize.of(2)]
  }
  return [indentUnit.of('  '), EditorState.tabSize.of(2)]
}

export const editorAppearance: Extension = [mokoEditorTheme, syntaxHighlighting(mokoHighlightStyle)]
