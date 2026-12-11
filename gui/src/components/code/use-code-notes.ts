import type { ChatCodeNotesPayload, CodeNote } from '@moko/agent-contract'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { ChatMessage } from '../../lib/chat'
import { getCodeVersion } from '../../lib/code-versions'
import type { MarkedNote, NoteAnchor } from './code-note-marks'

interface NotesOn {
  codeVersionId: string
  version: number
  text: string
  notes: CodeNote[]
}

interface NotesState {
  chatId: string
  on?: NotesOn
  dismissed: string[]
  openId?: string
  anchors: Record<string, NoteAnchor>
  flash?: { id: string; nonce: number }
}

export interface ShownNote extends CodeNote {
  number: number
  line: number
  stale: boolean
}

interface SentCode {
  codeVersionId: string
  version: number
  text: string
}

export function latestSentCode(messages: readonly ChatMessage[] | undefined): SentCode | undefined {
  let latest: SentCode | undefined
  for (const message of messages ?? []) {
    if (message.role !== 'user') continue
    for (const attachment of message.attachments ?? []) {
      if (attachment.kind === 'code' && attachment.version >= (latest?.version ?? 0)) {
        latest = {
          codeVersionId: attachment.codeVersionId,
          version: attachment.version,
          text: attachment.text,
        }
      }
    }
  }
  return latest
}

export function rangeText(text: string, fromLine: number, toLine: number): string {
  return text
    .split('\n')
    .slice(fromLine - 1, toLine)
    .join('\n')
}

export function markedNotes(notes: readonly CodeNote[], text: string): MarkedNote[] {
  return notes.map((note, index) => ({
    id: note.id,
    number: index + 1,
    kind: note.kind,
    fromLine: note.fromLine,
    toLine: note.toLine,
    original: rangeText(text, note.fromLine, note.toLine),
  }))
}

function fresh(chatId: string): NotesState {
  return { chatId, dismissed: [], anchors: {} }
}

function received(chatId: string, on: NotesOn): NotesState {
  return {
    chatId,
    on,
    dismissed: [],
    anchors: {},
    ...(on.notes[0] ? { openId: on.notes[0].id } : {}),
  }
}

export function useCodeNotes(chatId: string, messages: readonly ChatMessage[] | undefined) {
  const [state, setState] = useState<NotesState>(() => fresh(chatId))
  const current = state.chatId === chatId ? state : fresh(chatId)
  if (state.chatId !== chatId) setState(current)
  const reported = useRef(new Set<string>())
  const fetched = useRef(new Set<string>())
  const positions = useRef(new Map<string, { from: number; to: number }>())
  const latest = latestSentCode(messages)
  const latestRef = useRef(latest)
  latestRef.current = latest
  const stateRef = useRef(current)
  stateRef.current = current

  useEffect(() => {
    reported.current = new Set()
    fetched.current = new Set()
    positions.current = new Map()
  }, [chatId])

  const loadedVersion = current.on?.version ?? 0
  useEffect(() => {
    if (latest === undefined || latest.codeVersionId === '') return
    if (loadedVersion >= latest.version || fetched.current.has(latest.codeVersionId)) return
    fetched.current.add(latest.codeVersionId)
    let live = true
    getCodeVersion(chatId, latest.codeVersionId).then(
      (version) => {
        if (!live || version.notes.length === 0) return
        positions.current = new Map()
        setState((prev) =>
          prev.chatId !== chatId || (prev.on?.version ?? 0) >= version.version
            ? prev
            : received(chatId, {
                codeVersionId: version.id,
                version: version.version,
                text: version.text,
                notes: version.notes,
              }),
        )
      },
      () => fetched.current.delete(latest.codeVersionId),
    )
    return () => {
      live = false
    }
  }, [chatId, latest?.codeVersionId, latest?.version, loadedVersion])

  const receive = useCallback(
    (payload: ChatCodeNotesPayload) => {
      const sent = latestRef.current
      const text = sent?.version === payload.version ? sent.text : ''
      positions.current = new Map()
      setState(received(chatId, { ...payload, text }))
    },
    [chatId],
  )

  const on =
    current.on !== undefined && current.on.version === latest?.version ? current.on : undefined

  const takeDismissedNoteIds = useCallback((): string[] => {
    const { on: notesOn, dismissed } = stateRef.current
    const latestVersion = latestRef.current?.version
    if (notesOn === undefined || notesOn.version !== latestVersion) return []
    const ids = dismissed.filter((id) => !reported.current.has(id))
    for (const id of ids) reported.current.add(id)
    return ids
  }, [])

  const dismiss = useCallback((id: string) => {
    setState((prev) => {
      const remaining = (prev.on?.notes ?? []).filter(
        (note) => note.id !== id && !prev.dismissed.includes(note.id),
      )
      const openId = prev.openId === id ? remaining[0]?.id : prev.openId
      const { openId: _closed, ...rest } = prev
      return { ...rest, dismissed: [...prev.dismissed, id], ...(openId ? { openId } : {}) }
    })
  }, [])

  const open = useCallback((id: string | undefined) => {
    setState((prev) => {
      const { openId: _previous, ...rest } = prev
      return id === undefined ? rest : { ...rest, openId: id }
    })
  }, [])

  const flash = useCallback((id: string | undefined) => {
    setState((prev) => {
      const { flash: _previous, ...rest } = prev
      return id === undefined
        ? rest
        : { ...rest, flash: { id, nonce: (prev.flash?.nonce ?? 0) + 1 } }
    })
  }, [])

  const setAnchors = useCallback((list: NoteAnchor[]) => {
    for (const anchor of list)
      positions.current.set(anchor.id, { from: anchor.from, to: anchor.to })
    setState((prev) => {
      const changed = list.some((anchor) => {
        const before = prev.anchors[anchor.id]
        return before?.line !== anchor.line || before.stale !== anchor.stale
      })
      if (!changed) return prev
      return {
        ...prev,
        anchors: { ...prev.anchors, ...Object.fromEntries(list.map((a) => [a.id, a])) },
      }
    })
  }, [])

  const marked = useMemo(
    () =>
      on === undefined
        ? []
        : markedNotes(on.notes, on.text).filter((note) => !current.dismissed.includes(note.id)),
    [on, current.dismissed],
  )

  const shown: ShownNote[] =
    on === undefined
      ? []
      : on.notes.flatMap((note, index) =>
          current.dismissed.includes(note.id)
            ? []
            : [
                {
                  ...note,
                  number: index + 1,
                  line: current.anchors[note.id]?.line ?? note.fromLine,
                  stale: current.anchors[note.id]?.stale ?? false,
                },
              ],
        )

  return {
    version: on?.version,
    codeVersionId: on?.codeVersionId,
    notes: shown,
    allNotes: on?.notes ?? [],
    marked,
    openId: current.openId,
    flashRequest: current.flash,
    positions: positions.current,
    receive,
    takeDismissedNoteIds,
    dismiss,
    open,
    flash,
    setAnchors,
  }
}

export type CodeNotes = ReturnType<typeof useCodeNotes>
