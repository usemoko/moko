import type { ChatCodeEditorOpenPayload } from '@moko/agent-contract'
import { useEffect, useRef, useState } from 'react'

import { latestCodeVersion } from '../../lib/code-versions'
import type { ChatSession, CodeTurnHooks } from '../chat/use-chat-session'
import { noteNumeral } from './code-note-marks'
import { emptyDraft, useCodeDraft } from './use-code-draft'
import type { CodeDraft } from './use-code-draft'
import { useCodeNotes } from './use-code-notes'
import type { ShownNote } from './use-code-notes'

export interface NoteRef {
  version: number
  codeVersionId: string
  number: number
}

interface Viewing {
  id: string
  noteNumber?: number
}

export function prefillComposer(text: string, setDraft: (text: string) => void): void {
  setDraft(text)
  requestAnimationFrame(() => {
    const input = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')
    input?.focus()
    input?.setSelectionRange(input.value.length, input.value.length)
  })
}

function starterDraft(payload: ChatCodeEditorOpenPayload): CodeDraft {
  return {
    name: payload.name ?? emptyDraft(payload.language).name,
    language: payload.language,
    text: payload.starter ?? '',
  }
}

export function useCodeWorkspace(chatId: string, session: ChatSession, openEditor: () => void) {
  const { draft, setDraft, clear } = useCodeDraft(chatId)
  const messages = session.state.selected?.messages
  const notes = useCodeNotes(chatId, messages)
  const [viewing, setViewing] = useState<Viewing | undefined>(undefined)
  const [starter, setStarter] = useState<ChatCodeEditorOpenPayload | undefined>(undefined)
  useEffect(() => {
    setViewing(undefined)
    setStarter(undefined)
    setPending(undefined)
  }, [chatId])
  const draftRef = useRef(draft)
  draftRef.current = draft
  const openRef = useRef(openEditor)
  openRef.current = openEditor

  const turnHooks: CodeTurnHooks = {
    takeDismissedNoteIds: notes.takeDismissedNoteIds,
    onCodeNotes: notes.receive,
    onCodeEditorOpen: (payload) => {
      setViewing(undefined)
      openRef.current()
      if (draftRef.current.text.trim() === '') {
        setDraft(starterDraft(payload))
        setStarter(undefined)
      } else if (payload.starter !== undefined) {
        setStarter(payload)
      }
    },
  }

  const noteFor = (ref: NoteRef): ShownNote | undefined =>
    ref.version === notes.version
      ? notes.notes.find((note) => note.number === ref.number)
      : undefined

  const [pending, setPending] = useState<NoteRef | undefined>(undefined)
  const pendingNote = pending === undefined ? undefined : noteFor(pending)
  useEffect(() => {
    if (pendingNote === undefined) return
    setPending(undefined)
    notes.open(pendingNote.id)
    notes.flash(pendingNote.id)
  }, [pendingNote?.id])

  const openNote = (ref: NoteRef): void => {
    if (ref.version === latestCodeVersion(messages)) {
      setViewing(undefined)
      openRef.current()
      setPending(ref)
      return
    }
    if (ref.codeVersionId === '') return
    setViewing({ id: ref.codeVersionId, noteNumber: ref.number })
    openRef.current()
  }

  const hoverNote = (ref: NoteRef | undefined): void => {
    const note = ref === undefined ? undefined : noteFor(ref)
    if (note !== undefined) notes.flash(note.id)
  }

  const askAbout = (note: ShownNote): void =>
    prefillComposer(
      `About note ${noteNumeral(note.number)} on line ${note.line}: `,
      session.state.setDraft,
    )

  return {
    draft,
    setDraft,
    clear,
    notes,
    viewing,
    starter: starter?.starter === undefined ? undefined : starter,
    turnHooks,
    openVersion: (id: string) => {
      setViewing({ id })
      openRef.current()
    },
    closeVersion: () => setViewing(undefined),
    openNote,
    hoverNote,
    askAbout,
    replaceWithStarter: () => {
      if (starter !== undefined) setDraft(starterDraft(starter))
      setStarter(undefined)
    },
    dismissStarter: () => setStarter(undefined),
  }
}

export type CodeWorkspace = ReturnType<typeof useCodeWorkspace>
