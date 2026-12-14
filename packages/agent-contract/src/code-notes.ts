import { type } from 'arktype'

import { lazy } from './lazy.js'

const CODE_LANGUAGES = ['python', 'javascript', 'pseudocode'] as const
const CodeLanguage = lazy(() => type.enumerated(...CODE_LANGUAGES))
type CodeLanguage = typeof CodeLanguage.infer

const CODE_NOTE_KINDS = ['mistake', 'improve', 'question', 'good'] as const
const CodeNoteKind = lazy(() => type.enumerated(...CODE_NOTE_KINDS))
type CodeNoteKind = typeof CodeNoteKind.infer

const NOTE_NUMERALS = ['①', '②', '③', '④', '⑤'] as const
const MAX_CODE_NOTES = NOTE_NUMERALS.length

function noteNumeral(number: number): string {
  return NOTE_NUMERALS[number - 1] ?? String(number)
}

function noteNumber(numeral: string): number | undefined {
  const index = NOTE_NUMERALS.findIndex((item) => item === numeral)
  return index === -1 ? undefined : index + 1
}

export {
  CODE_LANGUAGES,
  CODE_NOTE_KINDS,
  CodeLanguage,
  CodeNoteKind,
  MAX_CODE_NOTES,
  NOTE_NUMERALS,
  noteNumber,
  noteNumeral,
}
