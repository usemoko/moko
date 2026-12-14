import type { Extension } from '@codemirror/state'
import type { CodeLanguage } from '@moko/agent-contract'

const GRAMMARS: Record<CodeLanguage, () => Promise<Extension>> = {
  python: () => import('@codemirror/lang-python').then(({ python }) => python()),
  javascript: () => import('@codemirror/lang-javascript').then(({ javascript }) => javascript()),
  pseudocode: () => Promise.resolve([]),
}

const loaded = new Map<CodeLanguage, Promise<Extension>>()

export function loadGrammar(language: CodeLanguage): Promise<Extension> {
  let grammar = loaded.get(language)
  if (grammar === undefined) {
    grammar = GRAMMARS[language]()
    loaded.set(language, grammar)
  }
  return grammar
}
