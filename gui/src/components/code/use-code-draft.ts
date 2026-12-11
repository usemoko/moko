import { CodeLanguage } from '@moko/agent-contract'
import { useCallback, useState } from 'react'

export interface CodeDraft {
  name: string
  language: CodeLanguage
  text: string
  copiedFrom?: number
}

export const LANGUAGE_LABELS: Record<CodeLanguage, string> = {
  python: 'Python',
  javascript: 'JavaScript',
  pseudocode: 'Pseudocode',
}

const DEFAULT_NAMES: Record<CodeLanguage, string> = {
  python: 'solution.py',
  javascript: 'solution.js',
  pseudocode: 'solution.txt',
}

export function emptyDraft(language: CodeLanguage = 'python'): CodeDraft {
  return { name: DEFAULT_NAMES[language], language, text: '' }
}

export function withLanguage(draft: CodeDraft, language: CodeLanguage): CodeDraft {
  const name = draft.name === DEFAULT_NAMES[draft.language] ? DEFAULT_NAMES[language] : draft.name
  return { ...draft, language, name }
}

function storageKey(chatId: string): string {
  return `moko.codeDraft.${chatId}`
}

function readDraft(chatId: string): CodeDraft {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storageKey(chatId)) ?? 'null')
    if (typeof parsed !== 'object' || parsed === null) return emptyDraft()
    const { name, language, text, copiedFrom } = parsed as Record<string, unknown>
    if (typeof text !== 'string' || !CodeLanguage.allows(language)) return emptyDraft()
    const fallback = DEFAULT_NAMES[language]
    return {
      name: typeof name === 'string' && name.trim() !== '' ? name : fallback,
      language,
      text,
      ...(typeof copiedFrom === 'number' ? { copiedFrom } : {}),
    }
  } catch {
    return emptyDraft()
  }
}

function writeDraft(chatId: string, draft: CodeDraft | undefined): void {
  try {
    if (draft === undefined) {
      localStorage.removeItem(storageKey(chatId))
    } else {
      localStorage.setItem(storageKey(chatId), JSON.stringify(draft))
    }
  } catch {
    return
  }
}

export function useCodeDraft(chatId: string) {
  const [state, setState] = useState(() => ({ chatId, draft: readDraft(chatId) }))
  const current = state.chatId === chatId ? state.draft : readDraft(chatId)
  if (state.chatId !== chatId) {
    setState({ chatId, draft: current })
  }
  const setDraft = useCallback(
    (draft: CodeDraft) => {
      setState({ chatId, draft })
      writeDraft(chatId, draft)
    },
    [chatId],
  )
  const clear = useCallback(() => {
    setState((prev) => ({ chatId, draft: { ...prev.draft, text: '' } }))
    writeDraft(chatId, undefined)
  }, [chatId])
  return { draft: current, setDraft, clear }
}
